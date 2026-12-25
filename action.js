// Entry point of the GitHub Action, see action.yml.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { INPUT_PATH, INPUT_STRICT, GITHUB_STEP_SUMMARY } = process.env;
if (!['true', 'false'].includes(INPUT_STRICT)) {
  console.log('::error::preopen: "strict" must be true or false.');
  process.exit(2);
}
// An absolute path, so that a missing folder is an error and never taken for owner/repo.
const args = [fileURLToPath(new URL('bin/preopen.js', import.meta.url)), path.resolve(INPUT_PATH)];
if (INPUT_STRICT === 'true') args.push('--strict');
const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: Infinity });
const output = stdout + stderr;

// File names from the repo are untrusted: without this, one could contain a workflow command.
const token = randomUUID();
console.log(`::stop-commands::${token}\n${output}\n::${token}::`);
// Indented text is a code block that the content cannot close.
if (GITHUB_STEP_SUMMARY) fs.appendFileSync(GITHUB_STEP_SUMMARY, `### preopen\n\n${output.replace(/^/gm, '    ')}\n`);

if (status === 1) console.log(`::error::preopen found ${INPUT_STRICT === 'true' ? 'entries that run by themselves' : 'suspicious entries'}. See the log or the job summary.`);
else if (status !== 0) console.log('::error::preopen could not check the folder. See the log.');
process.exitCode = status ?? 2;
