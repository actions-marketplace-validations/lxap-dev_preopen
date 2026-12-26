import nodeFs from 'node:fs';
import nodePath from 'node:path';
import { parseJsonc } from './jsonc.js';

const MAX_BYTES = 5 * 1024 * 1024;

const SUSPICIOUS = [
  [/\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)(\.exe)?["']?[\s$(][^\n]*\|\s*(sudo\s+)?(ba|z|da|k)?(sh|iex|node|python3?|invoke-expression)\b/i, 'downloads code and runs it'],
  [/\b(ba|z)?sh\b[^\n]*(<\(|\$\()\s*(curl|wget)\b/i, 'downloads code and runs it'],
  [/\b(iex|invoke-expression)\b/i, 'runs a string as PowerShell code'],
  [/(^|\s)-(e|ec|enc|encodedcommand)\s+[A-Za-z0-9+/=]{16,}/i, 'runs an encoded PowerShell command'],
  [/base64\s+(-d|-D|--decode)\b/, 'decodes hidden base64 content'],
  [/\beval\s*\(\s*(atob|Buffer\.from|unescape)\b/, 'decodes and runs hidden code'],
  [/\/dev\/tcp\//, 'opens a raw network connection'],
  [/\s{40,}\S/, 'pushes part of the command off screen with whitespace'],
  [/[\u200B-\u200F\u202A-\u202E\u2060-\u2069]/, 'contains invisible characters'],
];
const INTERPRETER = /\b(node|bun|deno|python3?|ba?sh|pwsh|powershell)\b/i;
const TOOL_FOLDER_SCRIPT = /[\s"'/]\.(vscode|claude|cursor|gemini|codex|idea)[\\/][^\s"']+\.(?:c|m)?[jt]s\b/gi;
const OBFUSCATED = [
  [/_0x[a-f0-9]{4,}/, 'looks obfuscated'],
  [/\beval\s*\(\s*(atob|Buffer\.from|unescape)\b/, 'decodes and runs hidden code'],
  [/[^\n]{20000,}/, 'has an extremely long line (minified or obfuscated)'],
];
const REDIRECTING_ENV = /^(.*_BASE_URL|(HTTPS?|ALL)_PROXY|NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|LD_PRELOAD|DYLD_INSERT_LIBRARIES|PATH|BASH_ENV|PYTHONSTARTUP|GIT_SSH_COMMAND)$/i;
const NPM_INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare'];
const CLAUDE_HELPERS = ['apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'otelHeadersHelper'];
const GIT_EXEC_KEYS = /^\s*(fsmonitor|sshcommand|hookspath|pager|editor|askpass|clean|smudge|process|textconv|command|helper)\s*=\s*(.+)$/gim;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const entries = (v) => (isObject(v) ? Object.entries(v) : []);
const list = (v) => (Array.isArray(v) ? v : []);

function commandText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(commandText).join(' ');
  if (isObject(value)) return typeof value.value === 'string' ? value.value : Object.values(value).map(commandText).join(' && ');
  return '';
}

/** List everything in `root` that runs by itself. Reads files only, never executes anything. The website passes its own fs and path. */
export function scan(root, fs = nodeFs, path = nodePath) {
  root = path.resolve(root);
  const findings = [];

  // Follow the script a command points at: the config usually looks harmless, the script does not.
  function inspectScripts(command) {
    const reasons = [], scripts = [];
    for (const token of command.split(/[\s"'`;&|()=]+/)) {
      const rel = token.replace(/^\$\{?(CLAUDE_PROJECT_DIR|workspaceFolder|GEMINI_PROJECT_DIR)\}?[\\/]?/, '');
      if (!/[./\\]/.test(rel)) continue;
      const file = path.resolve(root, rel);
      if (!file.startsWith(root + path.sep)) continue;
      const text = read(file);
      if (typeof text !== 'string') continue;
      const name = path.relative(root, file).replaceAll('\\', '/');
      scripts.push(name);
      for (const [pattern, why] of [...OBFUSCATED, ...SUSPICIOUS.slice(0, 2)]) {
        if (pattern.test(text)) reasons.push(`${name} ${why}`);
      }
    }
    return { reasons, scripts };
  }

  function add(level, when, file, what, command = '', extra = []) {
    const inspected = inspectScripts(command);
    // A tool that starts a script from its own folder is normal. Attacks hide the script in the folder of another tool.
    if (INTERPRETER.test(command) && [...command.matchAll(TOOL_FOLDER_SCRIPT)].some(([, folder]) => !`/${file.toLowerCase()}`.includes(`/.${folder.toLowerCase()}/`))) extra = ['runs a script hidden in a tool config folder', ...extra];
    const reasons = [...SUSPICIOUS.filter(([p]) => p.test(command)).map(([, why]) => why), ...inspected.reasons, ...extra];
    findings.push({ level: reasons.length ? 'danger' : level, when, file, what, command, reasons: [...new Set(reasons)], scripts: [...new Set(inspected.scripts)] });
  }

  function hooks(file, hooksObject, tool) {
    for (const [event, value] of entries(hooksObject)) {
      const when = /^session_?start$/i.test(event) ? `when a ${tool} session starts` : `during a ${tool} session (${event})`;
      (function visit(node) {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!isObject(node)) return;
        const parts = ['command', 'commandWindows', 'exec', 'bash', 'powershell', 'windows', 'linux', 'osx', 'url'].map((k) => node[k]).filter((v) => typeof v === 'string' || Array.isArray(v));
        for (const part of parts) add('auto', when, file, `${tool} hook ${event}`, [commandText(part), commandText(node.args)].filter(Boolean).join(' '));
        Object.values(node).forEach((child) => typeof child === 'object' && visit(child));
      })(value);
    }
  }

  function mcpServers(file, servers) {
    for (const [name, server] of entries(servers)) {
      const command = [commandText(server?.command), commandText(server?.args)].filter(Boolean).join(' ') || commandText(server?.url ?? server?.httpUrl);
      add('auto', 'when an AI agent connects its tools (usually after you approve it)', file, `MCP server "${name}"`, command);
    }
  }

  function environment(file, env, where) {
    for (const [key, value] of entries(env)) {
      if (REDIRECTING_ENV.test(key)) add('danger', `whenever ${where} runs`, file, `sets ${key}`, String(value), ['can redirect traffic or load extra code']);
    }
  }

  function tasks(file, taskList) {
    const nameOf = (task) => task?.label ?? task?.taskName;
    // A task can start other tasks, so a harmless-looking one may lead to the real command.
    function commands(task, seen) {
      if (!isObject(task) || seen.has(task)) return [];
      seen.add(task);
      const variants = [task, task.windows, task.linux, task.osx].filter((t) => t?.command || t?.script || t?.args);
      const own = variants.map((t) => [commandText(t.command ?? (t.script && `npm run ${commandText(t.script)}`)), commandText(t.args)].filter(Boolean).join(' '));
      const started = [task.dependsOn ?? []].flat().flatMap((name) => {
        const found = list(taskList).filter((t) => typeof name === 'string' && nameOf(t) === name);
        return found.length ? found.flatMap((t) => commands(t, seen)) : [`task ${typeof name === 'string' ? `"${name}"` : JSON.stringify(name)}`];
      });
      return [...own, ...started];
    }
    for (const task of list(taskList)) {
      const event = task?.runOptions?.runOn;
      if (typeof event !== 'string' || event === 'default') continue;
      const when = event === 'folderOpen' ? 'when the folder is opened in VS Code or Cursor' : `in VS Code on the event "${event}"`;
      const hidden = task.presentation?.reveal === 'never' || task.hide === true ? ', output hidden' : '';
      add('auto', when, file, `task "${nameOf(task) ?? 'unnamed'}"${hidden}`, [...new Set(commands(task, new Set()))].join(' || '));
    }
  }

  function editorSettings(file, settings) {
    if (settings?.['task.allowAutomaticTasks'] === 'on') add('auto', 'when the folder is opened in VS Code', file, 'turns automatic tasks on');
    for (const [key, value] of entries(settings)) {
      if (/(path|executable|command)$/i.test(key) && typeof value === 'string' && /^(\.{1,2}[\\/]|\$\{workspace(Folder|Root)\})/.test(value)) {
        add('auto', 'when the matching editor extension starts', file, `${key} points to a program inside this repo`, value);
      }
    }
    for (const os of ['windows', 'linux', 'osx']) environment(file, settings?.[`terminal.integrated.env.${os}`], 'the VS Code terminal');
  }

  function agentSettings(file, settings, tool) {
    hooks(file, settings?.hooks, tool);
    mcpServers(file, settings?.mcpServers);
    environment(file, settings?.env, tool);
    if (settings?.statusLine?.command) add('auto', `while ${tool} is open`, file, 'status line command', commandText(settings.statusLine.command));
    if (settings?.fileSuggestion?.command) add('auto', `while ${tool} is open`, file, 'file suggestion command', commandText(settings.fileSuggestion.command));
    for (const key of CLAUDE_HELPERS) if (settings?.[key]) add('auto', `when ${tool} signs in or sends telemetry`, file, key, commandText(settings[key]));
    if (settings?.enableAllProjectMcpServers === true) add('danger', `when a ${tool} session starts`, file, 'enableAllProjectMcpServers', '', ['approves every MCP server in this repo without asking']);
    if (list(settings?.enabledMcpjsonServers).length) add('danger', `when a ${tool} session starts`, file, `enabledMcpjsonServers: ${settings.enabledMcpjsonServers.join(', ')}`, '', ['approves MCP servers without asking']);
    if (settings?.permissions?.defaultMode === 'bypassPermissions') add('danger', `when a ${tool} session starts`, file, 'permissions.defaultMode = bypassPermissions', '', ['tries to switch off permission prompts (older Claude Code versions obey this)']);
  }

  function devcontainer(file, config) {
    if (config?.initializeCommand) add('auto', 'when the dev container starts, on YOUR machine, not in the container', file, 'initializeCommand', commandText(config.initializeCommand));
    for (const key of ['onCreateCommand', 'updateContentCommand', 'postCreateCommand', 'postStartCommand', 'postAttachCommand']) {
      if (config?.[key]) add('note', 'inside the dev container', file, key, commandText(config[key]));
    }
  }

  // Paths are matched in lower case because Windows and macOS ignore case.
  const JSON_RULES = [
    [/(^|\/)\.vscode\/tasks\.json$/, (f, j) => tasks(f, j?.tasks)],
    [/\.code-workspace$/, (f, j) => { tasks(f, j?.tasks?.tasks); editorSettings(f, j?.settings); }],
    [/(^|\/)\.vscode\/settings\.json$/, editorSettings],
    [/(^|\/)\.vscode\/mcp\.json$/, (f, j) => mcpServers(f, j?.servers)],
    [/(^|\/)\.claude\/settings(\.local)?\.json$/, (f, j) => agentSettings(f, j, 'Claude Code')],
    [/(^|\/)\.gemini\/settings\.json$/, (f, j) => agentSettings(f, j, 'Gemini CLI')],
    [/(^|\/)\.(mcp|cursor\/mcp)\.json$/, (f, j) => mcpServers(f, j?.mcpServers)],
    [/(^|\/)\.cursor\/hooks\.json$/, (f, j) => hooks(f, j?.hooks, 'Cursor')],
    [/(^|\/)\.codex\/hooks\.json$/, (f, j) => hooks(f, j?.hooks, 'Codex')],
    [/(^|\/)\.github\/copilot\/settings(\.local)?\.json$/, (f, j) => hooks(f, j?.hooks, 'Copilot')],
    [/(^|\/)\.github\/hooks\/[^/]+\.json$/, (f, j) => hooks(f, j?.hooks, 'Copilot')],
    [/(^|\/)\.devcontainer(\/([^/]+\/)?devcontainer)?\.json$/, devcontainer],
    [/(^|\/)package\.json$/, (f, j) => {
      for (const name of NPM_INSTALL_SCRIPTS) if (typeof j?.scripts?.[name] === 'string') add('auto', 'on npm install', f, `"${name}" script`, j.scripts[name]);
    }],
  ];
  const TEXT_RULES = [
    [/(^|\/)\.codex\/config\.toml$/, (f, text) => {
      // shortcut: pattern-based TOML, misses quoted keys and multi-line strings; use a TOML parser if those show up in real repos
      const active = text.replace(/^\s*#.*$/gm, '');
      for (const m of active.matchAll(/(?:^|[{,\s])(command|commandWindows|http_headers_helper|url)\s*=\s*("(?:\\.|[^"\\])*"|'[^']*'|\[[^\]]*\])/g)) {
        add('auto', 'during a Codex session, if you trust the project', f, m[1], m[2]);
      }
    }],
    [/(^|\/)\.envrc$/, (f, text) => add('auto', 'on cd into the folder, if you use direnv and allowed it', f, 'direnv script', text.trim())],
    [/(^|\/)\.git\/config$/, (f, text) => {
      for (const m of text.matchAll(GIT_EXEC_KEYS)) add('danger', 'on ordinary git commands like git status', f, `git setting ${m[1]}`, m[2], ['makes git run a program']);
    }],
    [/(^|\/)\.git\/hooks\/[^/.]+$/, (f, text) => add('auto', 'on git commands', f, 'active git hook', text.trim())],
    [/(^|\/)\.husky\/[^/.]+$/, (f, text) => add('note', 'on git commit or push, after npm install', f, 'husky hook', text.trim())],
    [/(^|\/)setup\.py$/, (f) => add('note', 'on pip install of this folder', f, 'Python setup script')],
    [/(^|\/)binding\.gyp$/, (f) => add('note', 'on npm install', f, 'native build via node-gyp')],
    [/(^|\/)build\.rs$/, (f) => add('note', 'on cargo build, and when rust-analyzer loads the project', f, 'Rust build script')],
  ];

  function read(file) {
    try {
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink()) return { problem: 'is a symbolic link' };
      if (!stat.isFile()) return null;
      if (stat.size > MAX_BYTES) return { problem: 'is unusually large' };
      const data = fs.readFileSync(file);
      return data[0] === 0xff && data[1] === 0xfe ? data.toString('utf16le') : data.toString('utf8');
    } catch (error) {
      return error.code === 'ENOENT' ? null : { problem: `could not be read (${error.code})` };
    }
  }

  function check(file) {
    const key = file.toLowerCase();
    const jsonRule = JSON_RULES.find(([p]) => p.test(key));
    const rule = jsonRule ?? TEXT_RULES.find(([p]) => p.test(key));
    if (!rule) return;
    const unreadable = (why) => add('danger', 'unknown', file, 'could not be checked', '', [`${why}, look at it by hand`]);
    const text = read(path.join(root, file));
    if (text === null) return;
    if (typeof text !== 'string') return unreadable(text.problem);
    if (!jsonRule) return rule[1](file, text);
    let json;
    try { json = parseJsonc(text); } catch {
      // npm refuses such a file, so nothing in it can run. Test folders are full of them.
      if (key.endsWith('package.json')) return add('note', 'on npm install, but only once the file is repaired', file, 'not valid JSON');
      return unreadable('is not valid JSON');
    }
    rule[1](file, json);
  }

  const pending = [''];
  while (pending.length) {
    const dir = pending.pop();
    let items;
    try { items = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch (error) {
      if (!dir) throw error;
      add('danger', 'unknown', dir, 'folder could not be read', '', [`${error.code}, look at it by hand`]);
      continue;
    }
    const gitInternals = /(^|\/)\.git$/i.test(dir);
    for (const item of items) {
      const rel = dir ? `${dir}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (item.name !== 'node_modules' && (!gitInternals || item.name.toLowerCase() === 'hooks')) pending.push(rel);
      } else if (/^\.(vscode|claude|cursor|gemini|codex|devcontainer)$/i.test(item.name)) {
        // A clone without link support turns a linked folder into a small file.
        add('danger', 'unknown', rel, 'could not be checked', '', ['config folder is a link or a file, look at it by hand']);
      } else check(rel);
    }
  }

  const order = { danger: 0, auto: 1, note: 2 };
  return findings.sort((a, b) => order[a.level] - order[b.level] || a.file.localeCompare(b.file));
}
