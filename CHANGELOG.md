# Changelog

## Unreleased

- Study: what the 1,000 most starred repos run by themselves
- Fewer false alarms: a tool that starts a script from its own config folder, broken `package.json` files in test folders, and word lists that contain "curl"

## 0.3.0 (2026-12-26)

- Website that checks a public GitHub repo in the browser, with the same scanner
- Follows VS Code tasks that start other tasks (`dependsOn`)
- Reports VS Code tasks that run on other automatic events
- Reports a config folder that is a link, also after a clone without link support
- `--json` lists the repo files a command points at (`scripts`)
- Hidden task output alone is no longer called suspicious

## 0.2.1 (2026-12-25)

- New display name for the GitHub Action, because "preopen" is taken in the Marketplace

## 0.2.0 (2026-12-25)

- GitHub Action with a report in the job summary

## 0.1.0 (2026-12-25)

- Checks VS Code, Cursor, Claude Code, Gemini CLI, Codex, Copilot, MCP, dev container, npm, git, direnv, Husky, Python, Rust and node-gyp files
- Flags download-and-run commands, hidden scripts, obfuscation, traffic redirects and self-approved MCP servers
- Checks local folders, GitHub repos and git URLs
- `--strict`, `--json`, `--branch`
