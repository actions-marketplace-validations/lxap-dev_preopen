// Checks the most starred GitHub repos with preopen. Reads file lists and the files the scanner asks for, runs nothing.
// Usage: node study/scan.mjs [count], then node study/summary.mjs. Finished repos are kept in results.jsonl and skipped next time.
import { execFile } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { promisify } from 'node:util';
import { check } from '../site/check.js';
const run = promisify(execFile), dir = import.meta.dirname, LIST = path.join(dir, 'repos.json'), OUT = path.join(dir, 'results.jsonl'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!fs.existsSync(LIST)) {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`https://api.github.com/search/repositories?q=stars:%3E1000&sort=stars&per_page=100&page=${page}`);
    if (!res.ok) throw new Error(`GitHub search ${res.status}`);
    all.push(...(await res.json()).items.map((r) => ({ name: r.full_name, stars: r.stargazers_count, language: r.language })));
    if (page < 10) await sleep(6500); // Without an account, search allows 10 requests per minute.
  }
  fs.writeFileSync(LIST, JSON.stringify([...new Map(all.map((r) => [r.name, r])).values()]));
}
async function one(repo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preopen-study-')), git = (...a) => run('git', a, { maxBuffer: 2.5e8, timeout: 120000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  try {
    await git('clone', '-q', '--bare', '--depth', '1', '--filter=blob:none', '--template=', '--', `https://github.com/${repo.name}.git`, tmp);
    const sha = (await git('-C', tmp, 'rev-parse', 'HEAD')).stdout.trim();
    const tree = (await git('-C', tmp, 'ls-tree', '-r', '-t', '-z', 'HEAD')).stdout.split('\0').filter(Boolean).map((l) => { const [meta, p] = l.split('\t'), [mode, type] = meta.split(' '); return { mode, type, path: p }; });
    const load = async (p) => {
      for (let i = 0; ; i++) {
        const res = await fetch(`https://raw.githubusercontent.com/${repo.name}/${sha}/${p.split('/').map(encodeURIComponent).join('/')}`).catch(() => undefined);
        if (res?.ok) return res.arrayBuffer();
        if (i === 4) throw new Error(`${p}: ${res?.status ?? 'network'}`);
        await sleep(2000 * 2 ** i);
      }
    };
    const { findings, files } = await check(tree, load);
    return { ...repo, sha, files, findings };
  } catch (e) { return { ...repo, error: e.code === 'TOO_LARGE' ? 'too many files' : String(e.stderr || e.message).slice(0, 200) }; } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
}
const done = new Set(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !r.error).map((r) => r.name) : []);
const queue = JSON.parse(fs.readFileSync(LIST)).slice(0, Number(process.argv[2] ?? 1000)).filter((r) => !done.has(r.name)), t = Date.now(); let n = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { const r = await one(queue.shift()); fs.appendFileSync(OUT, JSON.stringify(r) + '\n'); n++; if (r.error) console.log(r.name, r.error); } }));
console.log(n, 'repos in', Math.round((Date.now() - t) / 1000), 's');
