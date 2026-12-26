const API = 'https://api.github.com/repos';

export class CheckError extends Error {}

/** Accepts owner/repo, owner/repo@branch and GitHub links. Returns undefined for anything else. */
export function parseRepo(text) {
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:@(.+)|\/(?:tree|blob)\/(.+?)|\/(?!(?:tree|blob)\/).*)?\/?$/.exec(text.trim().replace(/[?#].*$/, ''));
  if (!m || /^\.+$/.test(m[2])) return undefined;
  return { owner: m[1], repo: m[2], branch: m[3], path: m[4] };
}

async function api(url, missing) {
  let res;
  try { res = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } }); } catch { throw new CheckError('GitHub could not be reached. Check your connection or ad blocker.'); }
  if (res.ok) return res.json();
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000, minutes = Math.max(1, Math.ceil((reset - Date.now()) / 60000));
    throw new CheckError(`GitHub allows about 30 checks per hour without an account.${reset ? ` Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` : ''}`);
  }
  if (res.status === 409) throw new CheckError('This repo is empty.');
  if (res.status === 404 || res.status === 422) throw Object.assign(new CheckError(missing), { missing: true });
  throw new CheckError(`GitHub answered with an error (${res.status}). Try again later.`);
}

/** One exact commit, so that the file list and the contents belong together. */
export async function openRepo({ owner, repo, branch, path }) {
  const commitOf = (ref) => api(`${API}/${owner}/${repo}/commits/${encodeURIComponent(ref ?? 'HEAD')}`, ref ? 'This repo or branch was not found. Private repos cannot be checked here.' : 'This repo was not found. Private repos cannot be checked here.');
  let commit;
  if (path) {
    // In a link like /tree/feat/x/src only GitHub knows where the branch ends and the folder starts.
    const parts = path.split('/').slice(0, 4);
    for (let i = 1; !commit; i++) {
      branch = parts.slice(0, i).join('/');
      try { commit = await commitOf(branch); } catch (error) { if (!error.missing || i === parts.length) throw error; }
    }
  } else commit = await commitOf(branch);
  // A renamed repo answers under its new name.
  const name = /github\.com\/([^/]+\/[^/]+)\/commit\//.exec(commit.html_url)?.[1] ?? `${owner}/${repo}`;
  const { tree, truncated } = await api(`${API}/${name}/git/trees/${commit.sha}?recursive=1`, 'The file list of this repo could not be read.');
  if (truncated) throw new CheckError('This repo is too large to check in the browser.');
  const encode = (path) => path.split('/').map(encodeURIComponent).join('/');
  return {
    name, branch, sha: commit.sha, tree,
    link: (path) => `https://github.com/${name}/blob/${commit.sha}/${encode(path)}`,
    async load(path) {
      let res;
      try { res = await fetch(`https://raw.githubusercontent.com/${name}/${commit.sha}/${encode(path)}`); } catch { /* reported below */ }
      // A file that is missing from the check must never look like a clean result.
      if (!res?.ok) throw new CheckError(`${path} could not be loaded, so the check was stopped. Try again.`);
      return res.arrayBuffer();
    },
  };
}
