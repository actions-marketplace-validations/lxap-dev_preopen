// Turns results.jsonl into the numbers and the table on site/top1000.html. Counts only what sits in the main folder of a repo.
import fs from 'node:fs';
import { momentOf } from '../site/moments.js';

const lines = fs.readFileSync(new URL('results.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const repos = [...new Map(lines.filter((r) => !r.error).map((r) => [r.name, r])).values()].sort((a, b) => b.stars - a.stars);
const inRoot = ({ file }) => /^(\.[^/]+\/.*|[^/]+)$/.test(file);
const own = (r) => r.findings.filter((f) => inRoot(f) && f.level !== 'note');
const count = (test) => repos.filter((r) => own(r).some(test)).length;
const MOMENTS = ['editor', 'agent', 'install', 'git', 'container'];
const numbers = {
  checked: repos.length, any: count((f) => MOMENTS.includes(momentOf(f))), ...Object.fromEntries(MOMENTS.map((m) => [m, count((f) => momentOf(f) === m)])),
  folderOpen: count((f) => /folder is opened/.test(f.when)), husky: count((f) => /^"prepare"/.test(f.what) && /husky/.test(f.command)),
  mcp: count((f) => f.what.startsWith('MCP')), agentHooks: count((f) => / hook /.test(f.what) && momentOf(f) === 'agent'), sessionStart: count((f) => /hook session_?start/i.test(f.what)),
  flagged: repos.filter((r) => r.findings.some((f) => f.level === 'danger')).length, approves: repos.filter((r) => r.findings.some((f) => /approves/.test(f.reasons.join()))).length,
};
console.log(numbers);
const rows = repos.map((r) => [r.name, r.stars, MOMENTS.filter((m) => own(r).some((f) => momentOf(f) === m)).join(' ')]);
fs.writeFileSync(new URL('../site/top1000.json', import.meta.url), `[\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]\n`);
