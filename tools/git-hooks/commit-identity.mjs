// Refuses a commit that an agent is about to make under someone else's name. The push hook would
// catch it later, but by then the commit has to be made again.
//
// Only Claude Code is recognised, by a variable it sets in every shell it opens. Another agent
// relies on its worktree's pinned identity and on its branch prefix (docs/34.1).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const HARNESSES = [{ variable: 'CLAUDECODE', account: 'agent-claudecode', prefix: 'claudecode' }];

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ author: string, committer: string }} names as Git would record them
 * @returns {string | null} what is wrong, or null when the commit may go ahead
 */
export function checkCommit(env, { author, committer }) {
  const harness = HARNESSES.find((h) => env[h.variable]);
  if (!harness || (author === harness.account && committer === harness.account)) return null;
  const other = author === harness.account ? committer : author;
  return `This commit would be made by ${other}, but ${harness.account} is making it. Work in your own worktree, on a ${harness.prefix}/ branch (docs/34).`;
}

const name = (variable) => execFileSync('git', ['var', variable], { encoding: 'utf8' }).replace(/ <[^>]*> \d+ [+-]\d+\s*$/, '');

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problem = checkCommit(process.env, { author: name('GIT_AUTHOR_IDENT'), committer: name('GIT_COMMITTER_IDENT') });
  if (problem) {
    console.error(`commit refused: ${problem}`);
    process.exit(1);
  }
}
