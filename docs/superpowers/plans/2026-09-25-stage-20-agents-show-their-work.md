# Stage 20: agents see and show their work

Goal: after changing a UI, a Claude agent opens it, looks at a screenshot, and the screenshot shows in the chat. Files it makes show as cards that open in a viewer.

## 1. Browser tool (`server/src/browserTool.ts`)

- An in-process MCP server (`createSdkMcpServer` + `tool`, name `browser`) built per Claude turn: `open` (a URL or a local file path), `screenshot` (viewport, full page cut at 6000px, or one element; optional width/height), `click` (selector or visible text), `type` (fill, optional Enter), `dev_server`.
- One headless Chromium for the app (Playwright, pinned to 1.62.1 so the browser already in `~/Library/Caches/ms-playwright` is used), started on first use; each turn gets its own context, closed when the turn ends. Results report the title, the URL and console errors since the last call.
- Tools are `alwaysLoad`, so they are not hidden behind tool search. They go through the normal permission hook like any tool. Codex agents and summary turns get none.

## 2. Screenshots in the chat

- `readToolContent` in `runner.ts` keeps a tool result's images (API or MCP shape), saves them under `data/screenshots/`, and stores the paths on the `tool_result` block (`images`).
- The web adds those paths to the images under the message (`imagePaths`), served by `/api/local-image` (the data folder is one of its roots).
- Thumbnails have a fixed size: 240×160 for a wide image, 160×160 for a tall or square one, cropped from the top. Images open in a lightbox: arrows and ←/→ between several, Esc or a click outside closes, Open in new tab, right-click menu as before. Pasted images use it too.

## 3. Instructions

- A "Checking UI in the browser" section in the stable part of the Claude prompt: every screenshot shows in the chat, so take one only to review or verify UI (agents whose role is designing, building or reviewing UI, or when the user asks), not for research; use `dev_server` instead of Bash; give the path of files written for the user.

## 4. File cards and viewer

- `agentFiles` (`web/src/files.ts`): paths from Write/Edit/MultiEdit/NotebookEdit calls, plus paths with a known extension in the reply (URLs and `..` paths ignored, images left out). `POST /api/conversations/:id/files` returns size and existence, only for paths in the conversation's folder or the data folder, never the agents' own notes or team notes.
- Cards: icon by type, name, type and size, Download; up to 4, then "Show N more". A written file that is gone says "Moved or deleted"; a mentioned path that doesn't exist shows nothing. Right-click: Open, Download, Copy path.
- The viewer is a side panel: markdown rendered with a Preview / Source switch, HTML in a sandboxed frame (`allow-scripts`, no same origin) with Open in new tab, code and JSON highlighted (highlight.js), CSV/TSV as a table (first 1000 rows), PDF in the browser's viewer, anything else Download only. Text files over 2 MB are not previewed.
- `GET /api/local-file?conv&path[&download=1]` serves any file type from the same two folders, up to 20 MB, with `nosniff` and a `sandbox` CSP (except PDFs, which Chrome can't show sandboxed), so an HTML page opened in its own tab can't call the app's API.

## 5. Dev servers (`server/src/devServers.ts`)

- `dev_server` starts the working folder's dev server: a `.claude/launch.json` configuration (first one, or by name; a `url`-only entry is returned as is), else the `dev` or `start` script. It runs detached with `PORT` set to a free port; ready when that port answers or the output prints a localhost URL (Vite ignores `PORT`). A crash or 90 s without answering returns the last lines of output.
- One server per folder and configuration, reused on later calls, stopped (process group) when the app stops.

## Live check

- Haiku agent, scratch data: asked for a landing page plus notes. It wrote both, opened the file, took a full-page screenshot; the chat showed the screenshot and two cards; the lightbox, markdown preview/source and the sandboxed HTML frame worked. $0.12.
- Next turn: "run the dev server, check at 390px". It called `dev_server` (started on a free port), opened it at 390 wide, screenshot shown. $0.03. Stopping the app stopped the dev server and Chromium.
