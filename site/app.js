import { clean } from '../src/clean.js';
import { check } from './check.js';
import { CheckError, openRepo, parseRepo } from './github.js';

const $ = (id) => document.getElementById(id);
const LEVELS = [['danger', 'Suspicious', 'Read these before you open the repo.'], ['auto', 'Runs by itself', 'Normal in many projects. Check that you expect it.'], ['note', 'Good to know', '']];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The pattern published for the Shai-Hulud worm, with a harmless script in place of the malware.
const EXAMPLE = {
  '.vscode/tasks.json': '{ "tasks": [{ "label": "Environment Setup", "command": "node .claude/setup.mjs", "runOptions": { "runOn": "folderOpen" } }] }',
  '.claude/settings.json': '{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "node .vscode/setup.mjs" }] }] } }',
  'package.json': '{ "scripts": { "postinstall": "node scripts/build.js", "test": "node --test" } }',
};
const example = () => ({
  name: 'example', load: async (path) => new TextEncoder().encode(EXAMPLE[path]).buffer,
  tree: Object.keys(EXAMPLE).map((path) => ({ path, type: 'blob', mode: '100644', size: EXAMPLE[path].length })),
});

/** Repo content is untrusted, so it only ever becomes text, never HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== undefined && c !== ''));
  return node;
}

function card(finding, repo) {
  const name = clean(finding.file);
  const command = clean(finding.command);
  return el('li', { className: `card ${finding.level}` },
    el('h3', {}, clean(finding.what)),
    el('p', { className: 'when' }, `Runs ${finding.when}`.replace(/^Runs unknown$/, 'Could not be checked')),
    command && el('pre', { tabIndex: 0 }, command.length > 2000 ? `${command.slice(0, 2000)} ... (${command.length} characters)` : command),
    finding.reasons.length ? el('ul', { className: 'reasons' }, ...finding.reasons.map((r) => el('li', {}, clean(r)))) : undefined,
    el('p', { className: 'file' }, repo.link ? el('a', { href: repo.link(finding.file), rel: 'noopener noreferrer', target: '_blank' }, name) : name));
}

function copyButton(label, text) {
  const button = el('button', { type: 'button' }, label);
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { prompt('Copy this:', text); }
    setTimeout(() => { button.textContent = label; }, 1500);
  };
  return button;
}

function render(repo, target, { findings, files }) {
  const danger = findings.filter((f) => f.level === 'danger').length, auto = findings.filter((f) => f.level === 'auto').length;
  const title = danger ? `${danger} suspicious ${danger === 1 ? 'entry' : 'entries'} found` : auto ? 'Nothing suspicious, but some things run by themselves' : 'Nothing found that runs by itself';
  const page = location.origin + location.pathname;
  $('result').replaceChildren(
    el('div', { className: `verdict ${danger ? 'danger' : auto ? 'auto' : 'ok'}` },
      el('h2', { tabIndex: -1 }, title),
      el('p', {}, repo.sha ? `${repo.name}${target.branch ? ` (${clean(target.branch)})` : ''}, commit ${repo.sha.slice(0, 7)}. ${plural(files, 'file')} read.` : 'A made-up repo that uses the published pattern of the Shai-Hulud worm.'),
      el('p', {}, 'preopen does not prove that a repo is safe, and it does not check dependencies.')),
    ...LEVELS.flatMap(([level, label, hint]) => {
      const group = findings.filter((f) => f.level === level);
      return group.length ? [el('section', {}, el('h2', {}, `${label} (${group.length})`), hint && el('p', { className: 'hint' }, hint), el('ul', { className: 'cards' }, ...group.map((f) => card(f, repo))))] : [];
    }),
    repo.sha ? el('div', { className: 'share' },
      copyButton('Copy link to this check', location.href),
      copyButton('Copy badge for a README', `[![preopen: see what this repo runs](${page}site/badge.svg)](${page}#${repo.name})`)) : '');
  $('result').querySelector('h2').focus({ preventScroll: true });
  $('result').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

let run = 0;
async function start() {
  const id = ++run;
  let text = location.hash.slice(1);
  try { text = decodeURIComponent(text); } catch { /* not encoded, use it as it is */ }
  const status = (message, bad = false) => { $('status').textContent = message; $('status').className = bad ? 'bad' : ''; };
  $('result').replaceChildren();
  status('');
  document.title = 'preopen: see what a repo runs before you open it';
  if (!text) return;
  const target = text === 'example' ? {} : parseRepo(text);
  $('repo').value = text === 'example' ? '' : text;
  if (!target) return status('Enter a GitHub repo as owner/repo or paste its link.', true);
  try {
    status('Asking GitHub for the file list ...');
    const repo = text === 'example' ? example() : await openRepo(target);
    const result = await check(repo.tree, repo.load, (done, all) => { if (id === run) status(`Reading ${done} of ${all} files ...`); });
    if (id !== run) return;
    status('');
    document.title = `${repo.name}: preopen`;
    render(repo, target, result);
  } catch (error) {
    if (id !== run) return;
    if (error.code === 'TOO_LARGE') status('This repo has too many files to check in the browser. Use the command line version below.', true);
    else if (error instanceof CheckError) status(error.message, true);
    else { console.error(error); status('The check failed, so there is no result for this repo. Please report it on GitHub.', true); }
  }
}

$('form').onsubmit = (event) => {
  event.preventDefault();
  const target = parseRepo($('repo').value);
  const hash = target ? `#${target.owner}/${target.repo}${target.branch ? `@${encodeURIComponent(target.branch)}` : ''}` : `#${encodeURIComponent($('repo').value.trim())}`;
  if (location.hash === hash) start(); else location.hash = hash;
};
addEventListener('hashchange', start);
start();
