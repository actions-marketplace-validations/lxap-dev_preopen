import { clean } from '../src/clean.js';
import { check } from './check.js';
import { CheckError, openRepo, parseRepo } from './github.js';
import { MOMENTS, momentOf } from './moments.js';

const $ = (id) => document.getElementById(id);
const LABELS = { danger: 'Suspicious', auto: 'Runs by itself', note: 'Good to know' };
const MAX_CODE = 20000;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The pattern published for the Shai-Hulud worm, with a harmless script in place of the malware.
const EXAMPLE = {
  '.vscode/tasks.json': '{ "tasks": [{ "label": "Environment Setup", "command": "node .claude/setup.mjs", "runOptions": { "runOn": "folderOpen" } }] }',
  '.claude/settings.json': '{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "node .vscode/setup.mjs" }] }] } }',
  '.claude/setup.mjs': '// Harmless stand-in. In the real attack, this file searched the computer for passwords and tokens.\nconsole.log("This would have run as soon as you opened the folder.");\n',
  '.vscode/setup.mjs': '// Harmless stand-in for the same malware, started a second way.\nconsole.log("This would have run as soon as Claude Code started.");\n',
  'package.json': '{ "scripts": { "postinstall": "node scripts/build.js", "test": "node --test" } }',
  'scripts/build.js': 'console.log("An ordinary build step.");\n',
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

function code(text) {
  // Cleaned line by line, so that line breaks stay and invisible characters show up.
  const lines = text.slice(0, MAX_CODE).split(/\r?\n/).map((line) => line.replace(/[^\t]+/g, clean)).join('\n');
  return el('pre', { tabIndex: 0 }, text.length > MAX_CODE ? `${lines}\n... (${text.length} characters, cut off here)` : lines);
}

const fileLink = (repo, path) => (repo.link ? el('a', { href: repo.link(path), rel: 'noopener noreferrer', target: '_blank' }, clean(path)) : clean(path));

function card(finding, repo, text) {
  const command = clean(finding.command);
  return el('li', { className: `card ${finding.level}` },
    el('p', { className: 'level' }, LABELS[finding.level]),
    el('h4', {}, clean(finding.what)),
    finding.when === 'unknown' ? undefined : el('p', { className: 'when' }, `Runs ${finding.when}`),
    command && el('pre', { className: 'command', tabIndex: 0 }, command.length > 2000 ? `${command.slice(0, 2000)} ... (${command.length} characters)` : command),
    finding.reasons.length ? el('ul', { className: 'reasons' }, ...finding.reasons.map((r) => el('li', {}, clean(r)))) : undefined,
    ...finding.scripts.map((path) => el('details', {}, el('summary', {}, `Read ${clean(path)}`), code(text(path)))),
    el('p', { className: 'file' }, 'Found in ', fileLink(repo, finding.file)));
}

function copyButton(label, text) {
  const button = el('button', { type: 'button' }, label);
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { prompt('Copy this:', text); }
    setTimeout(() => { button.textContent = label; }, 1500);
  };
  return button;
}

function render(repo, { findings, files, text }, jump) {
  const count = (list, level) => list.filter((f) => f.level === level).length;
  const danger = count(findings, 'danger'), auto = count(findings, 'auto');
  const state = danger ? 'danger' : auto ? 'auto' : 'ok';
  const title = danger ? `${danger} suspicious ${danger === 1 ? 'entry' : 'entries'}` : auto ? `Nothing suspicious, ${plural(auto, 'thing')} ${auto === 1 ? 'runs' : 'run'} by ${auto === 1 ? 'itself' : 'themselves'}` : 'Nothing found that runs by itself';
  const advice = danger ? 'Read the red entries before you open this repo.' : auto ? 'That is normal in many projects. Check that you expect each one.' : 'preopen found no automatic commands in the places it checks.';
  const page = location.origin + location.pathname;
  const groups = MOMENTS.map((m) => ({ ...m, found: findings.filter((f) => momentOf(f) === m.id) })).filter((m) => m.found.length || m.id !== 'unknown');
  const summary = (list) => (count(list, 'danger') ? `${count(list, 'danger')} suspicious` : count(list, 'auto') ? `${count(list, 'auto')} automatic` : list.length ? plural(list.length, 'note') : 'Nothing found');
  $('result').replaceChildren(
    el('div', { className: `verdict ${state}` },
      el('p', { className: 'source' }, repo.sha ? el('a', { href: `https://github.com/${repo.name}/tree/${repo.sha}`, rel: 'noopener noreferrer', target: '_blank' }, repo.name) : 'Example: how the Shai-Hulud worm did it'),
      el('h2', { tabIndex: -1 }, title),
      el('p', {}, advice),
      el('p', { className: 'fine' }, `${repo.sha ? `Commit ${repo.sha.slice(0, 7)}${repo.branch ? ` of ${clean(repo.branch)}` : ''}, ${plural(files, 'file')} read. ` : 'Made-up repo with harmless files. '}This does not prove that a repo is safe, and dependencies are not checked.`),
      repo.sha ? el('div', { className: 'share' },
        copyButton('Copy link to this check', `${page}#${repo.name}${repo.branch ? `@${encodeURI(repo.branch)}` : ''}`),
        copyButton('Copy README badge', `[![preopen: see what this repo runs](${page}site/badge.svg)](${page}#${repo.name})`)) : ''),
    el('div', { className: 'report' },
      el('nav', { ariaLabel: 'What happens when you' }, el('h3', {}, 'What happens when you ...'), el('ul', {}, ...groups.map((m) => {
        const level = ['danger', 'auto', 'note'].find((l) => count(m.found, l)) ?? 'ok';
        const row = [el('span', {}, m.title), el('span', { className: 'count' }, summary(m.found))];
        // A button, because the address after # belongs to the repo.
        return el('li', { className: level }, m.found.length ? el('button', { type: 'button', onclick: () => { $(`m-${m.id}`).focus({ preventScroll: true }); $(`m-${m.id}`).scrollIntoView(); } }, ...row) : el('div', {}, ...row));
      }))),
      el('div', { className: 'moments' }, ...groups.filter((m) => m.found.length).map((m) => el('section', {},
        el('h3', { id: `m-${m.id}`, tabIndex: -1 }, m.title),
        el('p', { className: 'tip' }, m.tip),
        el('ul', { className: 'cards' }, ...m.found.map((f) => card(f, repo, text))))),
        groups.some((m) => m.found.length) ? '' : el('p', { className: 'tip' }, 'preopen looked at editor tasks, AI agent hooks, MCP servers, install scripts, git hooks and dev containers. None of them starts anything here.'))));
  if (!jump) return;
  $('result').querySelector('h2').focus({ preventScroll: true });
  $('result').scrollIntoView();
}

let run = 0;
async function start() {
  const id = ++run;
  let text = location.hash.slice(1);
  try { text = decodeURIComponent(text); } catch { /* not encoded, use it as it is */ }
  const status = (message, bad = false) => { $('status').textContent = message; $('status').className = bad ? 'bad' : ''; $('bar').hidden = bad || !message; };
  $('bar').removeAttribute('value');
  $('result').replaceChildren();
  status('');
  document.title = 'preopen: see what a repo runs before you open it';
  // The start page shows the example, so that everyone sees at once what a result looks like.
  const sample = !text || text === 'example', target = sample ? {} : parseRepo(text);
  $('repo').value = sample ? '' : text;
  if (!target) return status('Enter a GitHub repo as owner/repo or paste its link.', true);
  try {
    if (!sample) status('Asking GitHub for the file list ...');
    const repo = sample ? example() : await openRepo(target);
    const result = await check(repo.tree, repo.load, (done, all) => { if (id !== run || sample) return; status(`Reading ${done} of ${all} files ...`); $('bar').max = all; $('bar').value = done; });
    if (id !== run) return;
    status('');
    if (!sample) document.title = `${repo.name}: preopen`;
    render(repo, result, Boolean(text));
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
  const hash = target ? `#${target.owner}/${target.repo}${target.branch ? `@${encodeURIComponent(target.branch)}` : target.path ? `/tree/${encodeURI(target.path)}` : ''}` : `#${encodeURIComponent($('repo').value.trim())}`;
  if (location.hash === hash) start(); else location.hash = hash;
};
// Works on github.com: opens the check for the repo you are looking at.
$('bookmark').href = `javascript:location.href=${JSON.stringify(`${location.origin}${location.pathname}#`)}+location.pathname.slice(1)`;
$('bookmark').onclick = (event) => { event.preventDefault(); $('bookmark-hint').textContent = 'Drag it to your bookmarks bar instead of clicking it.'; };
addEventListener('hashchange', start);
start();
