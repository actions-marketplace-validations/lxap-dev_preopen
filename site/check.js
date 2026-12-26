import { scan } from '../src/scan.js';

const ROOT = '/repo';
const MAX_FILES = 2000;
const PARALLEL = 32;

const failure = (code) => Object.assign(new Error(code), { code });

/** What the scanner needs from node:fs and node:path, on top of a git tree instead of a disk. */
function virtualRepo(tree, contents, wanted) {
  const nodes = new Map(), children = new Map([[ROOT, []]]);
  function addNode(full, entry) {
    if (nodes.has(full)) return;
    nodes.set(full, entry);
    if (entry.type !== 'blob') children.set(full, []);
    const slash = full.lastIndexOf('/'), parent = full.slice(0, slash);
    // Add a parent folder that the list does not mention, otherwise its files would be skipped silently.
    if (!children.has(parent)) addNode(parent, { type: 'tree' });
    children.get(parent).push({ name: full.slice(slash + 1), ...kind(entry) });
  }
  for (const entry of tree) addNode(`${ROOT}/${entry.path}`, entry);
  function kind(entry) {
    const link = entry.mode === '120000';
    // A submodule ("commit") is an empty folder until someone fetches it.
    return { isSymbolicLink: () => link, isDirectory: () => entry.type !== 'blob', isFile: () => entry.type === 'blob' && !link };
  }
  const path = {
    sep: '/',
    join: (a, b) => (b ? `${a}/${b}` : a),
    relative: (from, to) => to.slice(from.length + 1),
    resolve(base, rel = '') {
      const parts = [];
      const text = rel.replaceAll('\\', '/');
      for (const part of (text.startsWith('/') ? text : `${base}/${text}`).split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
      }
      return `/${parts.join('/')}`;
    },
  };
  const fs = {
    lstatSync(file) {
      const entry = nodes.get(file);
      if (!entry) throw failure('ENOENT');
      return { ...kind(entry), size: entry.size };
    },
    readdirSync: (dir) => children.get(dir),
    readFileSync(file) {
      const name = file.slice(ROOT.length + 1);
      if (!contents.has(name)) {
        wanted.add(name);
        throw failure('EAGAIN');
      }
      return contents.get(name);
    },
  };
  return { fs, path };
}

const bytes = (buffer) => Object.assign(new Uint8Array(buffer), {
  toString(encoding) { return new TextDecoder(encoding === 'utf16le' ? 'utf-16le' : 'utf-8', { ignoreBOM: true }).decode(this); },
});

/**
 * Scan a git tree. `load(path)` returns the content of one file as an ArrayBuffer.
 * The scanner decides which files it needs: run it, load what was missing, run it again until nothing is missing.
 */
export async function check(tree, load, onProgress = () => {}) {
  const contents = new Map();
  for (;;) {
    const wanted = new Set();
    const { fs, path } = virtualRepo(tree, contents, wanted);
    const findings = scan(ROOT, fs, path);
    if (!wanted.size) return { findings, files: contents.size, text: (path) => contents.get(path).toString() };
    if (contents.size + wanted.size > MAX_FILES) throw failure('TOO_LARGE');
    const queue = [...wanted], total = contents.size + queue.length;
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length) {
        const name = queue.pop();
        contents.set(name, bytes(await load(name)));
        onProgress(contents.size, total);
      }
    }));
  }
}
