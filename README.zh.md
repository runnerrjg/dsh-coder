# dsh-coder

[English](./README.md) | 简体中文

面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的类 VS Code **代码模式**工作台：左侧资源管理器，中间是 Monaco 多标签编辑器与终端，右侧是官方 agent 会话。

它以独立的 out-of-tree 插件形式发布，不改动任何现有 dsh 包。从侧边栏进入代码模式，退出后回到你原来的会话界面。

![dsh-coder 代码模式](./docs/screenshot.png)

## 功能

- **三栏工作台**：资源管理器 / 编辑器 / 会话，列宽可拖拽、双击复位，布局记在 `localStorage` 中。
- **Monaco 编辑器**：多标签、语法高亮、查找替换、撤销重做、未保存标记、`Cmd/Ctrl+S` 保存、基线冲突提示条。标签页归属于 **workspace**：在同一 workspace 内新建会话或切换历史，打开的文件、当前标签和未保存标记都会保留。
- **图片预览**：`png/jpg/jpeg/gif/webp/avif/bmp/ico/svg` 以图片形式渲染，而不是当源码打开；透明图片带棋盘格背景，点击会话中的图片路径也能直接显示。这类标签没有保存动作，也没有语言模式。
- **资源管理器（VS Code 形态）**：标题工具栏（新建文件 / 新建文件夹 / 刷新 / 全部折叠 / 更多菜单）；可折叠的 “Open Editors” 区；根目录行；22px 行高、每层 8px 缩进参考线、按类型着色的文件图标；树获得焦点时按名称过滤（高亮匹配、目录上显示匹配数、`Esc` 清除）；按会话 workspace 惰性加载，由目录级 `changes` 订阅刷新，折叠时取消订阅。agent 新建或修改的文件按 VS Code 工作区配色标注 —— 新增绿色 `A`、修改黄色 `M`、删除红色 `D` —— 标签条与 Open Editors 同步显示相同颜色；有 Git 时基线是 `git status`（提交后标记消失），全新的非 Git 项目里出现的文件一律按新增着色。右键菜单、行内重命名、删除、复制/剪切/粘贴均保留；窗口较窄时资源管理器收成 48px 图标栏，悬停展开。
- **会话面板**：以其 `embedded` 变体复用官方 `conversation.content` Component Factory，流式回复、工具调用卡片、输入框和模型选择器全部是原生实现。
- **文件变更列表**：通过 `conversation.input.dock` 挂载，固定在输入框正上方，且仅在代码模式出现。折叠态标题显示 “N files · checkpoint k”，右侧是 Keep / Revert / Review；每行给出文件图标、文件名、所在目录和 `+/−` 行数，点击行即在编辑器中打开该文件。列表只收录 **agent 文件工具真正写入** 的路径：Host 监听 `fs/write-intent`、`fs/edit-intent`、`fs/delete-intent`，把每次工具调用关联到 Session 并记录写前/写后行数，因此原本就存在且从未被碰过的文件永远不会出现（通过 bash 造成的改动不会记录）。有 Git 时行数取自 `diff --numstat`，无 Git 时取自写前/写后计数。Keep 把文件标记为已接受（资源管理器与标签条同步褪色）并推进 checkpoint；Revert 在确认后恢复被跟踪文件、删除新增文件（无 Git 基线时不可用）。单个轮询循环驱动该列表（agent 运行时 0.6s，空闲 2s），目录 watch 触发即时刷新，文件集合、颜色与行数因此始终跟随 agent 的写入。
- **会话头部**：新建会话（保留当前 workspace 并留在代码模式）、历史下拉（按最近活动排序、排除子 agent、当前会话打勾、运行中的显示圆点）和设置（打开官方设置外壳）。
- **agent 变更 diff**：当编辑器之外有任何写入改动文件，标签会被标记，编辑器就地转为 “磁盘最新内容 ↔ 编辑器内容” 的内联 diff；悬停改动区域会在右下角出现 Keep / Undo，每个 hunk 一次决策，全部 hunk 处理完后一次性写回（全保留则不写，撤销部分则写入合并结果）。Host 保存每个文件的 **首次写入前** 文本，因此在写入时已关闭、之后才从变更列表或树中打开的文件，同样能进入这套内联 diff。新建文件没有删除侧，整个正文作为一条新增块着色 —— 不会出现空的红色删除行。agent 写入侧是正常可编辑的编辑器：可以手工修正，改动会在短暂延迟后落盘（无需先按 Keep）；此后的 Keep / Accept all 只采用已落盘内容，Undo / Discard all 则同时回滚手改与 agent 变更。在变更列表中按 Keep 会立即关闭对应 review 并取磁盘内容，已决策的改动不会重复展示。
- **内置终端**：xterm 终端、多标签、自动尺寸，走官方 `remote.terminal` attach 协议（snapshot + 有序输出 + 串行输入）。终端归属于 **workspace** 而非单个会话：从代码模式切回 agent 再切回、或在同一 workspace 内新建/切换会话，shell、scrollback 和标签都会保留；只有换到另一个 workspace 才开新的一组。

## 安装

```bash
# 从本地目录安装（以 link 方式，使用该目录自带的 node_modules）
dsh plugin --profile coder add /path/to/dsh-coder

# 或从仓库地址安装（安装过程会构建 lib）
dsh plugin --profile coder add github:runnerrjg/dsh-coder

# 或发布后按包名安装
dsh plugin --profile coder add dsh-coder

# 检查合成后的配置树里是否有 `# == dsh-coder` 层
dsh --profile coder --dump-config

# 启动 Web UI
dsh --profile coder web
```

`dsh plugin add` 接受 `./dir`、`github:user/repo` 和 npm 包名。git 安装会执行本包的 `prepare` 脚本构建产物，因此 dsh 需要在 `allowBuilds` 中放行。

## 使用

1. 打开 dsh Web UI，点击会话面板右上角的 **Code**；左侧边栏收起，整个主区域变成工作台（展开按钮留在左上角）。
2. 若还没有会话，先选择一个 workspace/会话；代码模式跟随该会话的 workspace 根目录。
3. 在资源管理器中点击目录展开/折叠，点击文件在中间打开；树获得焦点时按名称过滤（`Esc` 清除），`F2` 重命名，`Delete` 删除；右侧会话照常使用。
4. `Cmd/Ctrl+S` 保存，`Cmd/Ctrl+J` 切换终端，`Cmd/Ctrl+Shift+E` 回到会话；退出代码模式会恢复你原来的侧边栏状态。

## 版本兼容

`engines.dsh` 声明为 `>=0.2.2-0 <0.2.4`，即同时支持 0.2.2 与 0.2.3。与 0.2.2 的差异已对照其源码核实：

| 依赖点 | 0.2.2 | 0.2.3 | 处理方式 |
| --- | --- | --- | --- |
| `conversation.content` 工厂 | 存在；接收 `variant/phase/hero` | 额外接收 `onWorkspaceSelected` | 两组字段都传；0.2.2 忽略多余字段 |
| `main` keyed slot + `layout.selectPanel` | 一致 | 一致 | 直接使用 |
| `conversation.session.header.utilities` 注册 | 存在（列表） | 一致 | 右上角 Code 入口注册于此 |
| `layout.toggleSidebar` | 存在 | 一致 | 进入代码模式收起侧边栏，退出时恢复 |
| `slots.inject(key, function*)` | 一致 | 一致 | 以 generator 形式使用 |
| `workspaceFiles.read/list/changes` | wire identity 为 SessionId（Typert 查找解析作用域） | 一致 | 传 sessionId 即可 |
| `terminal.*` | 第一个参数是 `Agent`；wire identity 为 SessionId | 一致 | 传 sessionId 即可 |
| `retainedBy.mainView` | 由 `ui-session` 声明 | 一致 | 用于定位当前会话 |
| `sidebarRight.openResource(address)` | 会话里的文件链接经它打开 | 一致 | 代码模式接管该调用，把 `dsh-resource://file/session/<id>/<path>` 交给本面板编辑器 |
| `uiWorkspace.startSession` / `openSession` | 存在（结尾会 `selectPanel(null)`） | 一致 | 头部的新建/历史动作使用它们，之后再选回本面板 |
| `settings.open` 快捷键 | 由 `ui-settings-general` 注册（desktop `primary+Comma`，Web `primary+Alt+Comma`） | 一致 | 设置外壳没有程序化入口，头部派发该 keydown |
| 会话摘要的工作目录 | 可能缺失 | 可能缺失 | 回退到 Host 的 `root` op |

因此切换 dsh 版本不需要改客户端：装上匹配的 dsh 即可。`ConversationContentInputProps` 上多出的字段会被 React 忽略，代码里没有版本分支。

## 写通道

dsh 的 `workspaceFiles` Remote 明确是只读的，因此本插件的 Host 端注册了一个带鉴权的 POST 路由 `/dsh-coder/api`（`auth: required`），提供：

| op | 说明 |
| --- | --- |
| `read` / `stat` | 文本内容与版本哈希 |
| `media` | 图片预览用的 base64 字节与 MIME；非图片扩展名会被拒绝 |
| `write` | 原子写（临时文件 + rename），带 `expectedVersion` 乐观并发校验 |
| `list` / `mkdir` / `remove` | 目录列举与创建/删除 |
| `root` | 该会话解析出的 workspace 根目录（会话摘要缺少路径时使用） |
| `vcs` | workspace 的 Git 基线状态 |
| `agentchanges` | 本会话 agent 文件工具写入的路径及其行数 |
| `diffstat` | 给定路径的行数增减（有基线时用 `git diff --numstat`，否则用写前/写后计数） |
| `baseline` | agent 首次写入所替换掉的文本，支撑“写入时文件已关闭”的编辑器内 review |
| `revert` | 把被跟踪文件恢复到基线，并删除新增文件 |

每个路径都先按会话解析 workspace 根目录（`workspaceFiles.scopeOf`），再拒绝 `..`、绝对路径逃逸、符号链接逃逸以及 `.git` 内写入；单文件上限 8 MiB，写入前再次校验版本。

## 开发

```bash
npm install          # 安装依赖（prepare 会先构建一次）
npm run build        # worker → inline → host lib/index.js + client lib/client.js
npm run typecheck    # tsc --noEmit
npm test             # Host 单测/集成测试 + 客户端 bundle smoke test
```

构建方式匹配 dsh 的客户端加载器：

- `lib/client.js` 是被 `window.__ModuleLoader__.load({ id, factory })` 包裹的 CommonJS 闭包工厂。
- 只有平台模块（`react`、`react-dom`、`@deepseek-ai/cordis` 等）保持 external `require`；Monaco、xterm 与全部业务代码内联，单文件约 5.7 MB（gzip 约 1.4 MB）。
- Monaco 的 `editor.worker` 单独以 IIFE 构建，内联为字符串，运行时经 Blob URL 变成 worker，因此不需要宿主提供资源路由。
- Monaco 与 xterm 的 CSS 由构建插件收集为文本，首次挂载时注入单个 `<style>`。

### 目录

```
src/index.ts                  Host 插件：路由注册与错误映射
src/host/files.ts             读写核心：路径校验、原子写、版本哈希
src/client/index.ts           客户端插件：主面板、session 作用域 slot、侧边栏入口
src/client/panel/             头部入口、工作台外壳、会话发现
src/client/explorer/          树、Open Editors 与变更订阅
src/client/editor/            Monaco 引导、标签编辑、diff 视图、worker 入口
src/client/chat/              官方会话的 embedded 变体
src/client/terminal/          xterm + remote.terminal attach 客户端
src/client/ui/                图标与 design-token 样式
```

## 已知限制

- **语言智能**：Monaco 只带内置的 Monarch 高亮与基础编辑能力 —— 没有 TypeScript/JSON 语言服务 worker，也没有 LSP 补全。
- **平台**：写通道是同源 HTTP，面向 Web UI；Desktop（`file://` + IPC fetch）尚未验证。
- **终端**：没有 `retain` keep-alive，长时间空闲的终端可能被宿主回收；重连依赖 snapshot 恢复画面。
- **diff 基线**：比较的是“编辑器加载或最后一次保存的内容”与“磁盘最新内容”；git HEAD 尚未接入。
- **端到端**：本仓库还没有针对运行中 dsh Web UI 的 Playwright 冒烟测试；现有覆盖是 Host 路由集成测试、路径安全单测，以及客户端 bundle 的加载/注册冒烟测试。

## License

MIT
