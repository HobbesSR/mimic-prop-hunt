// Commits and pushes carry the name of whoever made them. The push half is astra_test's own test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkCommit } from '../tools/git-hooks/commit-identity.mjs';
import { checkPush, credentialUsername, pinScope } from '../tools/git-hooks/pre-push.mjs';
import { takePlace } from '../tools/machine-lock.mjs';

const HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'git-hooks');
const pinned = (value, scope = 'worktree') => ({ scope, value });
const agent = {
  remote: 'forgejo',
  username: pinned('agent-codex'),
  name: pinned('agent-codex'),
  email: pinned('codex@local.host'),
  commits: [{ sha: 'abc1234', committerEmail: 'codex@local.host' }],
};

test('a worktree- or environment-pinned agent identity may push its own commits', () => {
  assert.deepEqual(checkPush(agent), []);
  assert.deepEqual(checkPush({ ...agent, username: pinned('agent-codex', 'command'), email: pinned('codex@local.host', 'command') }), []);
});

test('identity inherited from shared config, or missing, is refused', () => {
  assert.match(checkPush({ ...agent, username: undefined }).join('\n'), /credential username is not set/);
  assert.match(checkPush({ ...agent, name: pinned('agent-claudecode', 'local') }).join('\n'), /user.name \(agent-claudecode\) comes from local config/);
  assert.match(checkPush({ ...agent, email: pinned('x@y', 'global') }).join('\n'), /user.email .* comes from global config/);
});

test('an agent account must push under its own name, and only its own commits', () => {
  assert.match(checkPush({ ...agent, name: pinned('agent-hermes') }).join('\n'), /does not match user.name agent-hermes/);
  const foreign = Array.from({ length: 7 }, (_, i) => ({ sha: `f${i}`, committerEmail: 'someone@else' }));
  const problems = checkPush({ ...agent, commits: [...agent.commits, ...foreign] });
  assert.equal(problems.length, 6);
  assert.match(problems.at(-1), /2 more commits/);
});

test('an agent account may push only its own namespace; the human may push any', () => {
  assert.deepEqual(checkPush({ ...agent, refs: ['refs/heads/codex/fix', 'refs/heads/codex/old'] }), []);
  const problems = checkPush({ ...agent, refs: ['refs/heads/codex/fix', 'refs/heads/claudecode/fix', 'refs/heads/codexish', 'refs/tags/v1'] });
  assert.deepEqual(problems.map((problem) => problem.split(' not ')[1]), ['refs/heads/claudecode/fix.', 'refs/heads/codexish.', 'refs/tags/v1.']);
  const human = { ...agent, username: pinned('corey'), name: pinned('HobbesSR'), email: pinned('codex@local.host') };
  assert.deepEqual(checkPush({ ...human, refs: ['refs/heads/codex/fix'] }), []);
});

test('local config counts as the branch identity only when read from an onbranch include', () => {
  const files = new Set(['c:/home/.config/git/agents/codex.inc']);
  assert.equal(pinScope({ scope: 'local', origin: 'file:C:/home/.config/git/agents/codex.inc' }, files), 'branch');
  assert.equal(pinScope({ scope: 'local', origin: 'file:C:/repo/.git/config' }, files), 'local');
  assert.equal(pinScope({ scope: 'global', origin: 'file:C:/home/.config/git/agents/codex.inc' }, files), 'global');
});

test('the credential username takes the scope of the last entry that covers the URL with its value', () => {
  const url = 'http://forge:3000/corey/repo.git';
  const entry = (scope, key, value = 'agent-codex') => ({ scope, key, value });
  assert.equal(credentialUsername([], '', url), undefined);
  assert.deepEqual(credentialUsername([entry('global', 'credential.username'), entry('worktree', 'credential.http://forge:3000/.username')], 'agent-codex', url),
    { scope: 'worktree', value: 'agent-codex' });
  // A pin for another URL, or with another value, does not vouch for this one.
  assert.equal(credentialUsername([entry('global', 'credential.username'), entry('worktree', 'credential.http://forge:3000/other.username')], 'agent-codex', url).scope, 'global');
  assert.equal(credentialUsername([entry('global', 'credential.username'), entry('worktree', 'credential.username', 'agent-hermes')], 'agent-codex', url).scope, 'global');
  assert.equal(credentialUsername([entry('worktree', 'credential.http://*:3000.username')], 'agent-codex', url).scope, 'unrecognised');
});

test('the installed hook blocks an unpinned push and allows a pinned one', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'identity-hook-'));
  // Isolate from the developer's own git config and environment-injected identity.
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'none'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', CLAUDECODE: '' };
  const git = (...args) => spawnSync('git', ['-C', path.join(dir, 'work'), ...args], { encoding: 'utf8', env });
  const remote = pathToFileURL(path.join(dir, 'remote.git')).href;
  try {
    spawnSync('git', ['init', '-q', '--bare', path.join(dir, 'remote.git')], { env });
    spawnSync('git', ['init', '-q', path.join(dir, 'work')], { env });
    git('config', 'extensions.worktreeConfig', 'true');
    git('config', 'user.name', 'agent-claudecode'); // the shared fallback the hook must not accept
    git('config', 'user.email', 'claudecode@local.host');
    git('remote', 'add', 'forgejo', remote);
    git('commit', '-q', '--allow-empty', '-m', 'first');
    git('config', 'core.hooksPath', HOOKS); // after the commit, whose branch the commit hook would refuse

    const refused = git('push', '-q', 'forgejo', 'HEAD:refs/heads/a');
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /user.name \(agent-claudecode\) comes from local config/);

    git('config', '--worktree', 'user.name', 'agent-claudecode');
    git('config', '--worktree', 'user.email', 'claudecode@local.host');
    git('config', '--worktree', `credential.${remote}.username`, 'agent-claudecode');
    const allowed = git('push', '-q', 'forgejo', 'HEAD:refs/heads/claudecode/a');
    assert.equal(allowed.status, 0, allowed.stderr);
    const wrongBranch = git('push', '-q', 'forgejo', 'HEAD:refs/heads/a');
    assert.notEqual(wrongBranch.status, 0);
    assert.match(wrongBranch.stderr, /may push only refs\/heads\/claudecode\/\*/);

    // Without worktree pins, the checked-out branch's namespace supplies the identity.
    git('config', '--worktree', '--remove-section', 'user');
    git('config', '--worktree', '--remove-section', `credential.${remote}`);
    const include = path.join(dir, 'claudecode.inc').replaceAll('\\', '/');
    writeFileSync(include, `[user]\n\tname = agent-claudecode\n\temail = claudecode@local.host\n[credential "${remote}"]\n\tusername = agent-claudecode\n`);
    git('config', 'includeIf.onbranch:claudecode/**.path', include);
    const unpinned = git('push', '-q', 'forgejo', 'HEAD:refs/heads/claudecode/b');
    assert.notEqual(unpinned.status, 0);
    assert.match(unpinned.stderr, /credential username is not set/);
    git('switch', '-q', '-c', 'claudecode/b');
    const byBranch = git('push', '-q', 'forgejo', 'HEAD:refs/heads/claudecode/b');
    assert.equal(byBranch.status, 0, byBranch.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an agent may commit only under its own name, and people are left alone', () => {
  const claude = { CLAUDECODE: '1' }, own = 'agent-claudecode', branch = 'refs/heads/claudecode/fix';
  assert.equal(checkCommit(claude, { author: own, committer: own, branch }), null);
  assert.match(checkCommit(claude, { author: 'HobbesSR', committer: 'HobbesSR', branch }), /made by HobbesSR, but agent-claudecode/);
  assert.match(checkCommit(claude, { author: own, committer: 'agent-codex', branch }), /made by agent-codex/);
  assert.match(checkCommit({}, { author: 'HobbesSR', committer: 'agent-codex', branch: 'refs/heads/codex/fix' }), /made by HobbesSR, but agent-codex/);
  assert.equal(checkCommit({}, { author: 'HobbesSR', committer: 'HobbesSR', branch: 'refs/heads/main' }), null);
});

test('any agent commits only to its own branches', () => {
  const by = (account, branch) => checkCommit({}, { author: account, committer: account, branch });
  assert.equal(by('agent-codex', 'refs/heads/codex/fix'), null);
  assert.match(by('agent-codex', 'refs/heads/main'), /only to codex\/ branches, not main/);
  assert.match(by('agent-codex', 'refs/heads/codexish'), /not codexish/);
  assert.match(by('agent-antigravity', 'refs/heads/codex/fix'), /not codex\/fix/);
  assert.match(by('agent-antigravity', ''), /not a detached HEAD/);
});

test('the installed hook refuses commits and merges in the wrong name or place', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'identity-commit-'));
  const base = { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, 'none'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', GIT_EDITOR: 'true' };
  const git = (as, ...args) => spawnSync('git', ['-C', dir, '-c', `user.name=${as}`, '-c', 'user.email=a@b', ...args], { encoding: 'utf8', env: { ...base, CLAUDECODE: '' } });
  const claude = (as, ...args) => spawnSync('git', ['-C', dir, '-c', `user.name=${as}`, '-c', 'user.email=a@b', ...args], { encoding: 'utf8', env: { ...base, CLAUDECODE: '1' } });
  const empty = ['commit', '-q', '--allow-empty', '-m', 'x'], merge = ['merge', '-q', '--no-ff', '--no-edit'];
  const passes = (run) => assert.equal(run.status, 0, run.stderr);
  const refused = (run, why) => { assert.notEqual(run.status, 0); assert.match(run.stderr, why); };
  try {
    git('person', 'init', '-q', '-b', 'main');
    git('person', 'config', 'core.hooksPath', HOOKS);
    passes(git('person', ...empty));
    refused(claude('HobbesSR', ...empty), /made by HobbesSR/);
    refused(git('agent-codex', ...empty), /not main/);
    git('person', 'switch', '-q', '--detach');
    refused(git('agent-codex', ...empty), /not a detached HEAD/);
    git('person', 'switch', '-q', '-c', 'codex/one', 'main');
    passes(git('agent-codex', ...empty));
    git('person', 'switch', '-q', '-c', 'claudecode/two', 'main');
    refused(claude('HobbesSR', ...merge, 'codex/one'), /made by HobbesSR/);
    git('person', 'merge', '--abort');
    passes(claude('agent-claudecode', ...merge, 'codex/one'));
    // Stopped partway through a rebase, HEAD is detached but the work is still going to the branch.
    git('person', 'switch', '-q', 'codex/one');
    passes(spawnSync('git', ['-C', dir, '-c', 'user.name=agent-codex', '-c', 'user.email=a@b', 'rebase', '-q', '-i', '--keep-empty', '--no-ff', 'HEAD~1'], { encoding: 'utf8', env: { ...base, CLAUDECODE: '', GIT_SEQUENCE_EDITOR: 'sed -i s/^pick/edit/' } }));
    assert.equal(git('person', 'branch', '--show-current').stdout.trim(), '');
    passes(git('agent-codex', 'commit', '-q', '--amend', '--allow-empty', '-m', 'y'));
    refused(git('agent-antigravity', 'commit', '-q', '--amend', '--allow-empty', '--reset-author', '-m', 'z'), /not codex\/one/);
    passes(git('agent-codex', 'rebase', '--continue'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the hooks can be imported from a command line', () => {
  for (const hook of ['commit-identity', 'pre-push']) {
    const run = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(path.join(HOOKS, `${hook}.mjs`)).href)})`], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
  }
});

test('the runner refuses an unknown suite before starting any of the others', () => {
  const check = path.join(HOOKS, '..', 'check.mjs');
  for (const args of [['constructor'], ['licences', 'constructor'], ['__proto__'], ['no-such-test']]) {
    const run = spawnSync(process.execPath, [check, ...args], { encoding: 'utf8' });
    assert.equal(run.status, 1, args.join(' '));
    assert.equal(run.stdout, '');
    assert.ok(run.stderr.startsWith(`There is no suite called ${args.at(-1)}. There are:`), run.stderr);
    assert.match(run.stderr, /\blicences\b/);
  }
});

test('a light suite on its own neither builds nor waits', () => {
  // Give the child no cargo or inherited place. Fail on the first lock probe even on a free machine.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(path|ci|machine_lock_held|forgejo_actions)$/i.test(key)));
  env.PATH = HOOKS;
  const guard = `import net from 'node:net'; net.connect = () => { throw new Error('A light suite checked for a place'); };`;
  const run = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(guard), path.join(HOOKS, '..', 'check.mjs'), 'licences', '--no-wait',
  ], { encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^passed\s+licences\b/m);
});

test('heavy test runs take the free places, and the next one waits its turn', async () => {
  // Any free ports will do, so that this never meets a real run.
  const ports = await Promise.all([0, 0, 0].map(() => new Promise((done) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
  })));
  const [alone, ...places] = ports, said = [], inside = {};
  const take = (more) => takePlace({ alone, places, poll: 20, patience: 10_000, env: {}, ...more });
  const first = await take({ env: inside }), second = await take();
  await assert.rejects(take({ wait: false }), new RegExp(`busy with pid ${process.pid} in `));
  // Both places must still be taken to tell a bypass from an ordinary success.
  assert.equal(inside.MACHINE_LOCK_HELD, 'shared');
  for (const env of [inside, { CI: 'true' }, { FORGEJO_ACTIONS: 'true' }]) {
    const release = await take({ wait: false, env });
    release();
  }
  assert.equal(inside.MACHINE_LOCK_HELD, 'shared');
  const third = await take({
    log(line) {
      said.push(line);
      if (said.length === 1) first();
    },
  });
  assert.equal(inside.MACHINE_LOCK_HELD, undefined);
  third();
  second();
  assert.match(said.join('\n'), /^Waiting for pid \d+ in .*\nStarted after/);
  // A benchmark with no time to answer, or to say who it is, still has the computer.
  const benchmark = net.createServer((s) => s.on('error', () => {})).listen(alone, '127.0.0.1');
  await new Promise((done) => benchmark.once('listening', done));
  await assert.rejects(take({ wait: false }), /busy with something/);
  benchmark.close();
});
