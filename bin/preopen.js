#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { scan } from '../src/scan.js';

const HELP = `preopen: see what a repo will run before you open it

  preopen [folder]              check a folder (default: current folder)
  preopen owner/repo            download a GitHub repo to a temp folder and check it
  preopen https://...           same for any git URL

  --branch <name>   check this branch of a remote repo
  --strict          exit 1 for anything that runs by itself, not only suspicious things
  --json            machine-readable output
  --version, --help

Exit codes: 0 nothing suspicious, 1 suspicious, 2 error. preopen never runs code from the repo.`;

// Repo content is untrusted: escape codes could rewrite the terminal and hide a finding.
const clean = (s) => s.replace(/[\x00-\x1f\x7f-\x9f\u200B-\u200F\u202A-\u202E\u2060-\u2069]+/g, (c) => (/^[\r\n\t]+$/.test(c) ? ' ' : '\uFFFD'));
const color = (code, s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
const shorten = (s) => (s.length > 300 ? `${s.slice(0, 300)} ... (${s.length} characters)` : s);

function clone(source, branch) {
  const url = /^[\w.-]+\/[\w.-]+$/.test(source) ? `https://github.com/${source}.git` : source;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preopen-'));
  const args = ['-c', 'core.symlinks=false', '-c', `core.hooksPath=${path.join(dir, 'no-hooks')}`, 'clone', '--quiet', '--depth', '1', '--template=', '--no-recurse-submodules'];
  if (branch) args.push(`--branch=${branch}`);
  const target = path.join(dir, 'repo');
  const result = spawnSync('git', [...args, '--', url, target], { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' } });
  if (result.status !== 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new Error(result.error?.code === 'ENOENT' ? 'git is not installed' : `git clone failed: ${result.stderr.trim()}`);
  }
  return { dir, target };
}

function report(source, findings) {
  const titles = { danger: color('31;1', 'SUSPICIOUS'), auto: color('33;1', 'RUNS BY ITSELF'), note: color('2', 'GOOD TO KNOW') };
  console.log(`\npreopen ${clean(source)}\n`);
  for (const level of ['danger', 'auto', 'note']) {
    const group = findings.filter((f) => f.level === level);
    if (!group.length) continue;
    console.log(`${titles[level]} (${group.length})`);
    for (const f of group) {
      console.log(`\n  ${clean(f.file)}: ${clean(f.what)}`);
      console.log(`    when  ${clean(f.when)}`);
      if (f.command) console.log(`    runs  ${shorten(clean(f.command))}`);
      for (const reason of f.reasons) console.log(color('31', `    !     ${clean(reason)}`));
    }
    console.log('');
  }
  const danger = findings.filter((f) => f.level === 'danger').length;
  if (danger) console.log(`${danger} suspicious. Read these before you open the repo.`);
  else if (findings.length) console.log('Nothing suspicious found. The entries above still run code, so check that you expect them.');
  else console.log('Nothing in this repo runs by itself, as far as preopen can tell.');
}

let temp;
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { json: { type: 'boolean' }, strict: { type: 'boolean' }, branch: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } },
  });
  if (values.help) console.log(HELP);
  else if (values.version) console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  else {
    if (positionals.length > 1) throw new Error('Give one folder or repo at a time.');
    const source = positionals[0] ?? '.';
    let root = source;
    if (!fs.existsSync(source)) {
      if (!/^([\w.-]+\/[\w.-]+|https:\/\/.+|ssh:\/\/.+|git@.+:.+)$/.test(source)) throw new Error(`"${source}" is not a folder, owner/repo or git URL.`);
      temp = clone(source, values.branch);
      root = temp.target;
    } else if (values.branch) throw new Error('--branch only works with a remote repo.');
    else if (!fs.statSync(source).isDirectory()) throw new Error(`"${source}" is not a folder.`);
    const findings = scan(root);
    if (values.json) console.log(JSON.stringify({ source, findings }, null, 2));
    else report(source, findings);
    process.exitCode = findings.some((f) => f.level === 'danger' || (values.strict && f.level === 'auto')) ? 1 : 0;
  }
} catch (error) {
  console.error(`preopen: ${clean(error.message)}`);
  process.exitCode = 2;
} finally {
  if (temp) fs.rmSync(temp.dir, { recursive: true, force: true, maxRetries: 3 });
}
