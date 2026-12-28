// Refuses a commit that an agent is about to make under someone else's name, or away from its own
// branches. The push hook would catch either later, but by then the commit has to be made again.
//
// The first check needs to know which agent is at work. Only Claude Code is recognised, by a
// variable it sets in every shell it opens. The second holds for any agent's account (docs/34.1).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const HARNESSES = [{ variable: 'CLAUDECODE', account: 'agent-claudecode' }];
const HEADS = 'refs/heads/', AGENT = 'agent-';

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ author: string, committer: string, branch: string }} commit as Git would record it, with
 *   the full name of its branch, or '' when no branch is checked out
 * @returns {string | null} what is wrong, or null when the commit may go ahead
 */
export function checkCommit(env, { author, committer, branch }) {
  const account = HARNESSES.find((h) => env[h.variable])?.account ?? (committer.startsWith(AGENT) ? committer : null);
  if (!account) return null;
  const prefix = `${account.slice(AGENT.length)}/`, other = [author, committer].find((name) => name !== account);
  if (other) return `This commit would be made by ${other}, but ${account} is making it. Work in your own worktree, on a ${prefix} branch (docs/34).`;
  if (branch.startsWith(HEADS + prefix)) return null;
  return `${account} commits only to ${prefix} branches, not ${branch.replace(HEADS, '') || 'a detached HEAD'}. Run git switch -c ${prefix}<topic> first (docs/34).`;
}

function git(...args) {
  try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) {
    if (e.status === 1) return ''; // symbolic-ref, with no branch checked out
    throw e;
  }
}

/** The branch the commit will land on. A rebase detaches HEAD, and notes the branch it will move. */
function branch() {
  const noted = ['rebase-merge/head-name', 'rebase-apply/head-name'].map((file) => git('rev-parse', '--git-path', file)).find((file) => existsSync(file));
  return git('symbolic-ref', '-q', 'HEAD') || (noted ? readFileSync(noted, 'utf8').trim() : '');
}
const name = (variable) => git('var', variable).replace(/ <[^>]*> \d+ [+-]\d+$/, '');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problem = checkCommit(process.env, { author: name('GIT_AUTHOR_IDENT'), committer: name('GIT_COMMITTER_IDENT'), branch: branch() });
  if (problem) {
    console.error(`commit refused: ${problem}`);
    process.exit(1);
  }
}
