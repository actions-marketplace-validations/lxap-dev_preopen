# preopen

**See what a repo will run on your machine before you open it.**

![preopen reporting two suspicious auto-run entries](https://raw.githubusercontent.com/lxap-dev/preopen/main/docs/demo.svg)

Opening a folder can run code. VS Code tasks can start on folder open, Claude Code and Cursor hooks can start with a session, npm runs install scripts. In 2026 the [Shai-Hulud worm used exactly this](https://www.backslash.security/blog/shai-huluds-new-frontier/): it planted a `.vscode/tasks.json` and a `.claude/settings.json` that start malware when a developer opens the repo.

`preopen` lists every such entry in plain English and points out the suspicious ones. It only reads files and never runs code from the repo.

**[Check a repo in your browser](https://lxap-dev.github.io/preopen/)**, nothing to install.

Study: [What the 1,000 most starred GitHub repos run by themselves](https://lxap-dev.github.io/preopen/top1000.html)

## Use it

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing else to install and there are no dependencies.

```sh
npx @lxap-dev/preopen owner/repo      # check a GitHub repo before you clone it
npx @lxap-dev/preopen ./some-folder   # check a folder you already have
```

| Option | What it does |
| :-- | :-- |
| `--branch <name>` | checks another branch of a remote repo |
| `--strict` | exits with 1 for anything that runs by itself, handy in CI |
| `--json` | machine-readable output |

Exit codes: `0` nothing suspicious, `1` suspicious, `2` error.

## Use it in GitHub Actions

Fails a pull request that adds a suspicious auto-run file, and lists everything that runs by itself in the job summary. Save this as `.github/workflows/preopen.yml`:

```yaml
name: preopen
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
jobs:
  preopen:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: lxap-dev/preopen@v0.3.0
```

| Input | Default | What it does |
| :-- | :-- | :-- |
| `path` | `.` | folder to check |
| `strict` | `false` | `true` also fails for ordinary entries, such as a normal `postinstall` script |

A pull request can also change this workflow file, so review changes in `.github/workflows` yourself.

## What it checks

| When it would run | Files |
| :-- | :-- |
| Opening the folder | `.vscode/tasks.json`, `.vscode/settings.json`, `*.code-workspace` |
| Starting an AI agent | `.claude/settings.json`, `.cursor/hooks.json`, `.gemini/settings.json`, `.codex/`, `.github/hooks/`, `.github/copilot/settings.json` |
| Connecting agent tools | `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json` |
| Installing or building | `package.json` scripts, `binding.gyp`, `setup.py`, `build.rs` |
| Starting a dev container | `devcontainer.json`, including the one command that runs on your own machine |
| Using git or `cd` | `.git/config`, `.git/hooks/`, `.husky/`, `.envrc` |

An entry is **suspicious** if it downloads and runs code, hides a script in a tool config folder, looks obfuscated, redirects your AI or web traffic, or approves its own MCP servers. A config file that cannot be read is reported too, never skipped silently.

## What it cannot do

- It does not prove that a repo is safe. A normal-looking `npm test` can still be malicious.
- It does not check dependencies. Use `npm audit` or a similar tool for those.
- It does not look for prompt injection in files such as `CLAUDE.md`.
- It checks one branch at a time.
- VS Code asks for Workspace Trust, and agents have their own prompts. `preopen` tells you what you would be agreeing to.

## Contributing

Know another file that runs by itself? [Open an issue](https://github.com/lxap-dev/preopen/issues) with a link to its documentation. Run the tests with `npm test`.

[MIT](https://github.com/lxap-dev/preopen/blob/main/LICENSE) · made by [Lxap](https://github.com/lxap-dev)
