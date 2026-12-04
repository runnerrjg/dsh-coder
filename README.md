# dsh-coder

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 增加一个类 VS Code 的**代码模式**工作台：左侧资源管理器、中间 Monaco 多标签编辑器与终端、右侧官方 Agent 对话面板。

它作为独立的树外（out-of-tree）插件发布，不修改 dsh 任何既有包，安装后从侧边栏进入代码模式，退出即回到原来的对话界面。

## 功能

- **三栏工作台**：资源管理器 / 编辑器 / 对话，列宽可拖拽、双击复位，布局记忆在 `localStorage`。
- **Monaco 编辑器**：多标签、语法高亮、查找替换、撤销重做、未保存标记、`Cmd/Ctrl+S` 保存、编辑基线冲突提示；标签属于**工作区**——同一个工作区里新建会话或切换历史会话，打开的文件、当前标签与未保存标记都保持不变。
- **图片预览**：`png/jpg/jpeg/gif/webp/avif/bmp/ico/svg` 直接渲染图片（不从源码文本打开），透明图带棋盘格背景；对话里点图片文件链接即可看到图，这类标签没有保存与语言模式。
- **资源管理器（VS Code 形态）**：标题栏工具栏（新建文件 / 新建文件夹 / 刷新 / 全部折叠 / 更多菜单）；可折叠的「打开的编辑器」区；根文件夹行；22px 行高、每级 8px 缩进参考线与类型着色的文件图标；聚焦树后直接键入即可按名称过滤（匹配高亮、目录显示匹配数、`Esc` 清除）；按会话工作区懒加载，目录级 `changes` 订阅自动刷新（折叠即取消）；Agent 生成或修改的文件按 VS Code 工作树着色——新增绿色 `A`、修改黄色 `M`、删除红色 `D`，标签页与「打开的编辑器」同步同样的颜色；有 Git 时以 `git status` 为基线（提交后标记消失），没有 Git 新建的空工程则把目录里出现的所有文件都按新增着色；保留右键菜单、行内重命名、删除、复制/剪切/粘贴；窄窗口折叠为 48px 图标栏，hover 展开浮层。
- **对话面板**：通过官方 `conversation.content` Component Factory 以 `embedded` 变体复用，流式回复、工具调用卡片、输入框、模型选择都是原生实现。
- **文件修改列表**：挂载在 `conversation.input.dock`，固定在输入框正上方，只在代码模式出现。折叠头显示「N 个文件 · 检查点 k」，右侧是「保留 / 撤销 / 查看变更」；每行给出文件图标、文件名、所在目录、`+新增 / -删除` 行数，点击行在编辑器打开该文件。列表只包含 **Agent 文件工具真正写过的路径**：Host 监听 `fs/write-intent` / `fs/edit-intent` / `fs/delete-intent`，按工具执行关联 Session，并在写入前后记录行数，因此工作区里原有的、Agent 没碰过的文件永远不会出现（bash 等 shell 改动不在记录内）。有 Git 时行数取 `diff --numstat`，没有 Git 时用写入前后的行数。「保留」把当前文件记为已接受（资源管理器与标签页同步清除颜色）并推进检查点；「撤销」二次确认后恢复已跟踪文件、删除新增文件（没有 Git 基线时不可用）。列表由工作台统一轮询驱动（Agent 运行时 0.6s、空闲 2s），目录 watch 还会立即触发一次刷新，所以 Agent 写文件时文件集合、颜色和行数都会跟着变。
- **对话头**：新建会话（沿用当前工作区，新建后仍留在代码模式）、历史会话下拉（按最后活动时间排序，排除子代理，当前会话打勾，运行中带圆点）、设置（打开官方设置壳）。
- **Agent 改动 diff**：外部写入磁盘后标签页提示，编辑器就地把「磁盘最新 ↔ 编辑器内容」做成内联 diff；鼠标悬停到修改区域时右下角浮现「保留 / 撤销」，逐块决定，全部决定后一次性落盘（全保留不改写磁盘，撤回部分则写回合并结果）。
- **内置终端**：xterm 终端，多标签、自适应尺寸，走官方 `remote.terminal` 的 attach 协议（快照 + 有序输出 + 序列化输入）；终端属于**工作区**而不是某次对话——从代码模式切到 Agent 再切回来、或者在同一个工作区里新建会话/切换历史会话，shell、滚动缓冲区与标签都还在，只有换到另一个工作区才会另开一套。

## 安装

```bash
# 从本地目录安装（会链接，使用该目录自己的 node_modules）
dsh plugin --profile coder add /path/to/dsh-coder

# 或发布后用包名安装
dsh plugin --profile coder add dsh-coder

# 检查组合树，确认出现 # == dsh-coder 层
dsh --profile coder --dump-config

# 启动 Web UI
dsh --profile coder web
```

`dsh plugin add` 支持 `./dir`、`github:user/repo` 与 npm 包名。git 安装会执行本包的 `prepare` 脚本构建产物，需要在 dsh 的 `allowBuilds` 中放行。

## 使用

1. 打开 dsh Web UI，在对话面板右上角点击 **Code** 进入代码模式；左侧边栏会自动收起，把整块主区域让给工作台（左上角的展开按钮仍在）。
2. 若当前没有会话，先选择一个工作区/会话；代码模式跟随该会话的工作区根目录。
3. 资源管理器单击目录展开/折叠、单击文件在中间打开；聚焦树后直接键入可按名称过滤（`Esc` 清除），`F2` 重命名、`Delete` 删除；右侧对话照常发消息。
4. `Cmd/Ctrl+S` 保存，`Cmd/Ctrl+J` 开关终端，`Cmd/Ctrl+Shift+E` 回到对话界面；退出时代码模式会恢复你原来的侧边栏状态。

## 版本兼容

`engines.dsh` 声明为 `>=0.2.2-0 <0.2.4`，即同时支持 0.2.2 与 0.2.3。与 0.2.2 的差异已按源码核对：

| 依赖点 | 0.2.2 | 0.2.3 | 处理 |
| --- | --- | --- | --- |
| `conversation.content` 工厂 | 存在，入参 `variant/phase/hero` | 另含 `onWorkspaceSelected` | 两者都传；0.2.2 忽略多余字段 |
| `main` keyed 槽 + `layout.selectPanel` | 一致 | 一致 | 直接使用 |
| `conversation.session.header.utilities` 注册 | 存在（list） | 一致 | 右上角 Code 入口注册于此 |
| `layout.toggleSidebar` | 存在 | 一致 | 进入代码模式时收起左侧栏，退出时恢复 |
| `slots.inject(key, function*)` | 一致 | 一致 | 用 generator 形式 |
| `workspaceFiles.read/list/changes` | 线上标识为 SessionId（Typert lookup 解析 scope） | 同 | 传 sessionId 即可 |
| `terminal.*` | 首参是 `Agent`，线上标识为 SessionId | 同 | 传 sessionId 即可 |
| `retainedBy.mainView` | 由 `ui-session` 声明 | 同 | 用它定位当前会话 |
| `sidebarRight.openResource(address)` | 对话里的文件链接经它打开 | 同 | 代码模式下接管该调用，把 `dsh-resource://file/session/<id>/<path>` 交给本面板编辑器 |
| `uiWorkspace.startSession` / `openSession` | 存在（结束时 `selectPanel(null)`） | 同 | 对话头的新建/历史走它，落地后把本面板重新选中 |
| `settings.open` 快捷键 | `ui-settings-general` 注册（桌面 `primary+Comma`，Web `primary+Alt+Comma`） | 同 | 设置壳没有可编程入口，对话头的设置按钮派发该 keydown |
| 会话摘要工作目录 | 可能缺失 | 可能缺失 | 缺失时调宿主 `root` 接口 |

因此切换版本不需要改客户端代码，只需安装对应版本的 dsh；`ConversationContentInputProps` 的多余字段由 React 忽略，不做版本分支。

## 写盘通道

dsh 的 `workspaceFiles` Remote 明确只读，因此本插件的宿主半注册了一个受鉴权的 POST 路由 `/dsh-coder/api`（`auth: required`），提供：

| op | 说明 |
| --- | --- |
| `read` / `stat` | 读取文本内容与版本哈希 |
| `media` | 图片字节的 base64 与 MIME（图片预览用），非图片扩展名直接拒绝 |
| `write` | 原子写（临时文件 + rename），`expectedVersion` 乐观并发 |
| `list` / `mkdir` / `remove` | 目录浏览与创建/删除 |
| `root` | 返回该会话解析后的工作区根（摘要缺路径时使用） |

所有路径先按会话解析工作区根（`workspaceFiles.scopeOf`），再拒绝 `..`、绝对路径逃逸、符号链接逃逸与 `.git` 内部写入；单文件大小上限 8 MiB，写入前二次校验版本。

## 开发

```bash
npm install          # 安装依赖（prepare 会先跑一次构建）
npm run build        # 构建 worker → 内联 → host lib/index.js + client lib/client.js
npm run typecheck    # tsc --noEmit
npm test             # host 单元/集成测试 + 客户端 bundle 冒烟测试
```

构建约定与 dsh 的客户端加载器一致：

- `lib/client.js` 是一个 CommonJS 闭包工厂，外包 `window.__ModuleLoader__.load({ id, factory })`。
- 只有平台模块（`react`、`react-dom`、`@deepseek-ai/cordis` 等）保持外部 `require`，Monaco / xterm 与全部业务代码内联，因此单文件约 5.7 MB（gzip 约 1.4 MB）。
- Monaco 的 `editor.worker` 单独打成 IIFE 后作为字符串内联，运行时用 Blob URL 构造 worker，避免依赖宿主的资源路由。
- Monaco 与 xterm 的 CSS 由构建插件收集为文本，首次挂载时注入一个 `<style>`。

### 目录

```
src/index.ts                  宿主插件：路由注册与错误映射
src/host/files.ts             读写核心：路径校验、原子写、版本哈希
src/client/index.ts           客户端插件：注册 main 面板、会话作用域槽、侧边栏入口
src/client/panel/             对话头部入口、工作台外壳、会话发现
src/client/explorer/          目录树、Open Editors 与变更订阅
src/client/editor/            Monaco 引导、标签编辑、Diff 视图、worker 入口
src/client/chat/              embedded 变体的官方对话
src/client/terminal/          xterm + remote.terminal attach 客户端
src/client/ui/                图标与设计 token 样式
```

## 已知限制

- **语言智能**：Monaco 只带内置 Monarch 高亮与基础编辑能力，未接入 TypeScript/JSON 语言服务 worker，也没有 LSP 补全。
- **平台**：写盘通道走同源 HTTP，面向 Web UI；Desktop（`file://` + IPC fetch）需另行验证。
- **终端**：未实现 `retain` 长连接保活，长时间空闲后终端可能被宿主回收；重连后以快照恢复屏幕。
- **diff 基线**：对比的是「编辑器载入/保存时的内容」与「磁盘最新内容」，暂未接入 git HEAD。
- **端到端验证**：本仓库未在已启动的 dsh Web UI 上跑过 Playwright 冒烟；当前验证覆盖宿主路由集成测试、路径安全单测与客户端 bundle 加载/注册冒烟。

## License

MIT
