# dsh-coder

English | [简体中文](./README.zh.md)

A VS Code-like **code mode** workbench for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): explorer on the left, Monaco multi-tab editor and terminal in the middle, the official agent conversation on the right.

It ships as a standalone out-of-tree plugin and modifies no existing dsh package. Enter code mode from the sidebar, leave it to return to the conversation interface you had.

![dsh-coder code mode](./docs/screenshot.png)

## Features

- **Three-column workbench**: explorer / editor / conversation, with draggable column widths, double-click to reset, layout remembered in `localStorage`.
- **Monaco editor**: multiple tabs, syntax highlighting, find and replace, undo/redo, unsaved markers, `Cmd/Ctrl+S` to save, baseline-conflict banner. Tabs belong to the **workspace**: creating a session or switching history within the same workspace keeps the open files, the active tab and the unsaved markers.
- **Add to conversation**: an editor selection, or a file or folder in the explorer, goes straight into the current session's composer. A file or folder sends one **`@path` reference** — the model reads it with its own tools, so no content is pasted into the message: 0.2.3 inserts a structured chip (file/folder glyph plus name), while 0.2.2 has no such API and gets the same `@path` written into an empty draft; a draft that already has text, or a busy composer, only gets a notice and is never overwritten. After sending, the official reference rules render it as a file or folder chip instead of gluing a `Directory: …` block or the file's text into the message. Only an **editor selection** still travels as a quote, because its code has to go with the message.
- **Image preview**: `png/jpg/jpeg/gif/webp/avif/bmp/ico/svg` render as images instead of opening as source text, transparent images get a checkerboard background, and clicking an image path in the conversation shows it. Such tabs have no save action and no language mode.
- **Explorer (VS Code shape)**: title toolbar (new file / new folder / refresh / collapse all / more menu); a collapsible "Open Editors" section; a root folder row; 22px rows, 8px indent guides per level and file icons tinted by type; with the tree focused, typing filters by name (highlighted matches, a match count on directories, `Esc` to clear); lazy loading per session workspace, refreshed by directory-level `changes` subscriptions that are dropped when a folder is collapsed. Files the agent creates or edits are colored like VS Code's working tree — green `A` for added, yellow `M` for modified, red `D` for deleted — and the tab strip and Open Editors carry the same colors; with Git the baseline is `git status` (marks disappear after a commit), and in a fresh non-Git project every file that appears is colored as added. The context menu, inline rename, delete and copy/cut/paste are kept; narrow windows collapse the explorer to a 48px icon rail that expands on hover.
- **Conversation panel**: reuses the official `conversation.content` Component Factory in its `embedded` variant, so streaming replies, tool-call cards, the composer and the model picker are all native.
- **File change list**: mounted through `conversation.input.dock` and pinned right above the composer, only in code mode. The folded header shows "N files · checkpoint k" with Keep / Revert / Review on the right; each row gives the file icon, name, directory and `+/−` line counts, and clicking a row opens the file in the editor. The list only contains paths the **agent's file tools actually wrote**: the Host listens to `fs/write-intent`, `fs/edit-intent` and `fs/delete-intent`, associates each tool call with a Session and records line counts before and after the write, so files that already existed and were never touched never appear (shell changes made through bash are not recorded). With Git the line counts come from `diff --numstat`; without Git they come from the before/after counts. Keep marks the file accepted (the explorer and the tab strip clear their colors in step) and advances the checkpoint; Revert, after a confirmation, restores tracked files and deletes added ones (unavailable without a Git baseline). One polling loop drives the list (0.6s while the agent runs, 2s idle), and a directory watch triggers an immediate refresh, so the file set, colors and counts follow the agent's writes.
- **Change card under each answer**: mounted in `conversation.chat.turnTail`, so a card belongs to exactly one Turn — which files that answer wrote, whether each was added, modified or deleted, its `+/−` line counts, and a "view changes" action that opens the inline diff in the editor. A single file is the card's whole row; several fold under an "N files changed" header whose action opens the first one. Paths come from that Turn's own tool calls (`write`, `edit`, `str_replace_editor`, `apply_patch`) while the Kind and the line counts still come from the same Host write record, so a project without Git works too; a deleted file states the fact instead of offering a gesture. Like the change list, it only appears in code mode, where it also hides the shipped deliverables card — that one would state the same change twice in the same place; the plain conversation keeps it.
- **Conversation header**: new session (keeps the current workspace and stays in code mode), a history dropdown (sorted by last activity, sub-agents excluded, the current session checked, running ones dotted) and settings (opens the official settings shell).
- **Agent change diff**: when something outside the editor writes a file, the tab is flagged and the editor turns "latest on disk ↔ editor contents" into an inline diff in place; hovering a changed region reveals Keep / Undo at the bottom right, one decision per hunk, all written once when no hunk is left (keeping everything writes nothing, undoing some writes the merged result back). The Host keeps each file's **pre-first-write** text, so a file that was closed at write time and only opened later (or from the change list) still enters the same inline diff. A created file has nothing on the removed side, so its whole body is colored as one added block — no empty red deletion line. The side the agent wrote is a normal editable editor: it can be corrected by hand and the edit is written through to disk after a short pause (pressing Keep first is not required); Keep / Accept all from then on just adopts what is already written, while Undo / Discard all rolls back both the hand edit and the agent's change. Pressing Keep in the change list closes the matching review immediately and takes the disk contents, so already-decided changes are not shown again.
- **Built-in terminal**: xterm terminals, multiple tabs, auto-resizing, over the official `remote.terminal` attach protocol (snapshot + ordered output + serialized input). Terminals belong to the **workspace** rather than to one conversation: switching from code mode to the agent and back, or creating/switching sessions inside a workspace, keeps the shell, the scrollback and the tabs; only moving to another workspace opens a new set.

## Install

```bash
# From a local directory (links it, using that directory's own node_modules)
dsh plugin --profile coder add /path/to/dsh-coder

# Or from the repository URL (the install builds lib)
dsh plugin --profile coder add github:runnerrjg/dsh-coder

# Or by package name once published
dsh plugin --profile coder add dsh-coder

# Check the composed tree for the `# == dsh-coder` layer
dsh --profile coder --dump-config

# Start the Web UI
dsh --profile coder web
```

`dsh plugin add` accepts `./dir`, `github:user/repo` and npm package names. A git install runs this package's `prepare` script to build its artifacts, so dsh has to allow it in `allowBuilds`.

## Usage

1. Open the dsh Web UI and click **Code** in the top right of the conversation panel; the left sidebar collapses and the whole main area becomes the workbench (the expand button stays in the top left).
2. If there is no session yet, pick a workspace/session first; code mode follows that session's workspace root.
3. In the explorer, click a directory to expand or collapse it and a file to open it in the middle; with the tree focused, typing filters by name (`Esc` clears), `F2` renames and `Delete` deletes; the conversation on the right works as usual.
4. `Cmd/Ctrl+S` saves, `Cmd/Ctrl+J` toggles the terminal and `Cmd/Ctrl+Shift+E` returns to the conversation; leaving code mode restores the sidebar state you had.
5. The gear at the top right of the chat column opens **Coder Settings** (MCP / skills / rules); the dialog's "Agent 设置" link still reaches the shipped Settings surface.

## Coder Settings

The gear docks this plugin's settings panel over the main editor column instead of opening a modal. It uses a vertical navigation rail (search box, then 服务器 / 扩展 / 市场 groups) beside a settings page of grouped cards; selecting a row opens its editor as a sub-page with a back arrow. All pages apply to code mode only:

| Tab | Reads | Writes | Notes |
| --- | --- | --- | --- |
| MCP | `mcp` in `.dsh-coder/settings.json` | Same file | stdio / http / sse entries with create, edit, enable/disable and delete; "探活" performs a real `initialize` + `tools/list` handshake (5 s deadline, stdio child reaped immediately) |
| Skills | `.dsh-coder/skills/*/SKILL.md` | Same folder | `name` / `description` / `whenToUse` come from the frontmatter; create, edit, toggle and delete a whole skill folder |
| Rules | `~/.dsh/AGENTS.md`, `~/.agents/AGENTS.md`, the project-to-workspace `AGENTS.md` / `CLAUDE.md` / `*.local.md` chain, `.dsh/rules/*.md`, `.dsh-coder/rules/*.md` | Only `.dsh/rules` and `.dsh-coder/rules` | One grouped list with source badges; the Agent instruction chain stays read-only here so Agent mode cannot change by accident |

Isolation: none of this writes the Host's global `mcp` settings namespace, `.dsh/skills` or `.agents/skills`, so the plain conversation's MCP table, skill catalog and instruction chain never see these edits. `settings.json` is schema-checked (transport whitelist, `command` for stdio, http(s) for remote, bounded entry and field counts), written atomically with an `expectedVersion` check, and every rule/skill path goes through the same workspace containment as the editor.

### Marketplaces

The rail has one 市场 page that switches between 技能 and MCP, with search, category chips and a card grid whose cards install in place. The catalog addresses are the public ones dsh's own ecosystem plugins use:

| Marketplace | Address | Used by | Install result |
| --- | --- | --- | --- |
| MCP | `https://registry.modelcontextprotocol.io/v0/servers` | `dsh-mcp-connectors` reads the official MCP Registry | Writes `mcp` in `.dsh-coder/settings.json`; a remote (`streamable-http` / `sse`) wins, otherwise the npm package becomes `runtimeHint` (usually `npx`) plus its identifier. Servers with required environment variables install stopped until the fields are filled |
| Skills | `https://clawhub.ai/api/v1/skills` (search at `/api/v1/search`) | `dsh-skills-mcp-manager` reads skills.sh / ClawHub | Downloads `SKILL.md` into `.dsh-coder/skills/<slug>/SKILL.md`, which is then an ordinary code-mode skill |

Paging (both catalogs), search and the installed marker are resolved on the Host: 15 s timeout, 2 MB response cap, https only, and writes confined to `.dsh-coder/`. Catalog responses are not cached; switching or searching fetches again.

> Boundary: dsh's MCP manager is a process-wide service, so this release ships configuration management plus probe validation. Injecting these servers into a code-mode session needs a per-session MCP/skill scope from the platform.

## Version compatibility

`engines.dsh` is declared as `>=0.2.2-0 <0.2.4`, so both 0.2.2 and 0.2.3 are supported. The differences from 0.2.2 were checked against its source:

| Dependency | 0.2.2 | 0.2.3 | Handling |
| --- | --- | --- | --- |
| `conversation.content` factory | Present; takes `variant/phase/hero` | Also takes `onWorkspaceSelected` | Pass both; 0.2.2 ignores the extra fields |
| `main` keyed slot + `layout.selectPanel` | Same | Same | Used directly |
| `conversation.session.header.utilities` registration | Present (list) | Same | The top-right Code entry registers there |
| `conversation.chat.turnTail` + `useChat` standard prop | Present (list) | Same | The per-answer change card registers there; a missing slot or hook renders no card and leaves the rest of the conversation untouched |
| `input.addReferences` (structured `@path` chip) | Absent | Present | Without it the same `@path` goes into an empty draft (`setDraft`), only while the draft is empty and `phase` is `plain`; otherwise a notice is shown |
| `[data-changed-files]` (root of the deliverables card) | Present | Present | Hidden by style inside code mode so it does not repeat the per-answer card; the plain conversation keeps it |
| `layout.toggleSidebar` | Present | Same | Collapse the sidebar on entering code mode, restore it on exit |
| `slots.inject(key, function*)` | Same | Same | Used in generator form |
| `workspaceFiles.read/list/changes` | Wire identity is a SessionId (Typert lookup resolves the scope) | Same | Passing a sessionId is enough |
| `terminal.*` | First argument is an `Agent`; wire identity is a SessionId | Same | Passing a sessionId is enough |
| `retainedBy.mainView` | Declared by `ui-session` | Same | Used to locate the current session |
| `sidebarRight.openResource(address)` | File links in the conversation open through it | Same | Code mode takes the call over and hands `dsh-resource://file/session/<id>/<path>` to this panel's editor |
| `uiWorkspace.startSession` / `openSession` | Present (ends with `selectPanel(null)`) | Same | The header's new/history actions use them and re-select this panel afterwards |
| `settings.open` shortcut | Registered by `ui-settings-general` (desktop `primary+Comma`, Web `primary+Alt+Comma`) | Same | The settings shell has no programmatic entry, so the header dispatches that keydown |
| Session summary working directory | May be missing | May be missing | Falls back to the Host's `root` op |

Switching versions therefore needs no client change: just install the matching dsh. Extra fields on `ConversationContentInputProps` are ignored by React, and no version branch is taken.

## Write channel

dsh's `workspaceFiles` Remote is explicitly read-only, so the Host half of this plugin registers an authenticated POST route `/dsh-coder/api` (`auth: required`) providing:

| op | Description |
| --- | --- |
| `read` / `stat` | Text contents and the version hash |
| `media` | base64 bytes and MIME type for image previews; non-image extensions are rejected |
| `write` | Atomic write (temp file + rename) with `expectedVersion` optimistic concurrency |
| `list` / `mkdir` / `remove` | Directory listing and creation/removal |
| `root` | The resolved workspace root of the session (used when a session summary lacks the path) |
| `vcs` | The workspace's Git baseline status |
| `agentchanges` | Paths this session's agent file tools wrote, with their line counts |
| `diffstat` | Line deltas for the given paths (`git diff --numstat` when there is a baseline, before/after counts otherwise) |
| `baseline` | The text the agent's first write replaced, backing the in-editor review of files that were closed at write time |
| `revert` | Restore tracked files to their baseline and delete added ones |
| `coder-get` / `coder-save` | Read and atomically save the Coder Settings document (`.dsh-coder/settings.json`) after validation |
| `rules-list` / `rule-get` / `rule-write` / `rule-create` / `rule-remove` | Merged rule list and writes into the rule folders (the AGENTS.md chain is read-only) |
| `skills-list` / `skill-get` / `skill-save` / `skill-remove` | Skill list and SKILL.md reads/writes under `.dsh-coder/skills` |
| `mcp-probe` | One handshake against a configured MCP server |
| `market-list` | One page of the MCP Registry or ClawHub catalog, with installed markers |
| `market-install` | Install a catalog MCP server into the coder document, or download a catalog skill |

Every path first resolves the workspace root per session (`workspaceFiles.scopeOf`) and then rejects `..`, absolute-path escapes, symlink escapes and writes inside `.git`; single files are capped at 8 MiB and the version is checked again right before writing.

## Development

```bash
npm install          # install dependencies (prepare runs a first build)
npm run build        # worker → inline → host lib/index.js + client lib/client.js
npm run typecheck    # tsc --noEmit
npm test             # host unit/integration tests + the client bundle smoke test
```

The build matches dsh's client loader:

- `lib/client.js` is a CommonJS closure factory wrapped in `window.__ModuleLoader__.load({ id, factory })`.
- Only platform modules (`react`, `react-dom`, `@deepseek-ai/cordis`, …) stay external `require`s; Monaco, xterm and all business code are inlined, so the single file is about 5.7 MB (~1.4 MB gzipped).
- Monaco's `editor.worker` is built separately as an IIFE, inlined as a string and turned into a worker through a Blob URL at runtime, so no host asset route is needed.
- Monaco and xterm CSS is collected as text by a build plugin and injected as one `<style>` on first mount.

### Layout

```
src/index.ts                  Host plugin: route registration and error mapping
src/host/files.ts             Read/write core: path validation, atomic writes, version hashes
src/client/index.ts           Client plugin: main panel, session-scoped slots, sidebar entry
src/client/panel/             Header entry, workbench shell, session discovery
src/client/explorer/          Tree, Open Editors and change subscriptions
src/client/editor/            Monaco bootstrap, tab editing, diff view, worker entry
src/client/chat/              The official conversation in its embedded variant
src/client/terminal/          xterm + remote.terminal attach client
src/client/ui/                Icons and design-token styles
```

## Known limitations

- **Language intelligence**: Monaco ships only its built-in Monarch highlighting and basic editing — no TypeScript/JSON language-service worker and no LSP completion.
- **Platform**: the write channel is same-origin HTTP aimed at the Web UI; Desktop (`file://` + IPC fetch) still needs verification.
- **Terminal**: no `retain` keep-alive, so a long-idle terminal may be reclaimed by the host; reconnecting restores the screen from a snapshot.
- **Diff baseline**: compares "the contents the editor loaded or last saved" with "the latest contents on disk"; git HEAD is not wired in yet.
- **End-to-end**: this repository has no Playwright smoke run against a live dsh Web UI yet; coverage is the Host route integration tests, the path-safety unit tests and the client bundle load/register smoke test.

## License

MIT
