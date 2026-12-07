# Reach + REA Intelligence Suite Routing Rules

- When the user wants **external web, social, repository, video, job, stock, or podcast data** (GitHub, YouTube, Bilibili, V2EX, Web, Reddit, Xiaohongshu, Twitter/X, LinkedIn, Boss Zhipin, Xueqiu, Facebook, Instagram, Xiaoyuzhou) → follow the `agent-reach-ops` skill (`agent-reach` CLI, read-only, never install from PyPI).
- When the user wants to **inspect or reverse engineer shipped binaries, macOS/Linux/Windows executables, Electron/JS bundles, Android APKs, HAR network captures, or web app internals** → follow the `reverse-engineer-anything` skill (`rea` CLI / MCP, `rea-agents` v7.0.0+).
- When a task combines **both** (e.g., finding a repo, release, package, or discussion via Agent Reach and then inspecting or reverse-engineering its shipped artifact or capture via REA) → follow the `reach-rea-suite` orchestration skill.
