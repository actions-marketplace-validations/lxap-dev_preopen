/** The moments at which a repo can start something, in the order in which most people reach them. */
export const MOMENTS = [
  { id: 'unknown', title: 'Could not be checked', tip: 'Look at these files by hand before you open the repo.' },
  { id: 'editor', title: 'Open it in an editor', tip: 'When VS Code asks, choose "No, I don\'t trust the authors". In other editors, check that Workspace Trust is switched on.' },
  { id: 'agent', title: 'Start an AI agent', tip: 'Read these entries before you tell the agent to trust the folder or its MCP servers.' },
  { id: 'install', title: 'Install or build it', tip: '"npm install --ignore-scripts" installs without running npm scripts. For Python and Rust, read the build script first.' },
  { id: 'git', title: 'Use git or the terminal', tip: 'Hooks from a cloned repo stay off until something turns them on, usually npm install. direnv asks before it runs a new .envrc.' },
  { id: 'container', title: 'Start the dev container', tip: 'An initializeCommand runs on your own machine. The other commands run inside the container.' },
];

/** Sorts a finding by the text the scanner gives in `when`. */
export function momentOf({ when }) {
  if (when === 'unknown') return 'unknown';
  if (/dev container/.test(when)) return 'container';
  if (/\bgit\b|direnv/.test(when)) return 'git';
  if (/install|cargo/.test(when)) return 'install';
  if (/VS Code|editor/.test(when)) return 'editor';
  return 'agent';
}
