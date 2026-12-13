# dsh-ghd-freedownload

DSH（DeepSeek Harness）里的 **Ghost Downloader 下载进度药丸**：输入框上方实时显示下载进度、速度、剩余时间，行内可打开文件/文件夹、复制链接、取消下载，并对慢速任务一键「换源」。

> **它不含下载引擎。** 下载全部由本机的 Ghost Downloader 执行，插件只负责读取进度和发送暂停/继续/删除命令。

A **download-progress pill for Ghost Downloader inside DSH**: live progress, speed and ETA above the composer, with in-place open file / open folder / copy link / cancel, plus a one-click “find a faster mirror” for slow tasks.

> **It ships no download engine.** Every byte is downloaded by Ghost Downloader on your machine; this plugin only reads progress and sends pause / resume / remove commands.

仓库 / Repository: <https://github.com/mymofo/dsh-ghd-freedownload> · 作者 / Author: mymofo

## ⚠️ 前置条件：必须先安装 Ghost Downloader / Prerequisites: install Ghost Downloader first

### 中文

1. **下载并安装 Ghost Downloader**（Windows）。官方仓库：<https://github.com/XiaoYouChR/Ghost-Downloader-3>，在 Releases 里下载安装包。本插件验收使用的版本是 `ghd 4.6.6`（Ghost Downloader 3）。
2. **建议装在默认位置** `%LOCALAPPDATA%\Programs\Ghost Downloader`。装在别处时，设置环境变量 `GHD_BIN` 指向 `ghd.exe` 的完整路径，否则插件找不到它。
3. **启动一次 Ghost Downloader**（双击主程序）。之后不必一直开着：`ghd add` 在需要时会自动把 GD 拉起来（实测：把进程结束掉再 `ghd add`，约 1.4 秒内起了新进程并完成下载）。但 GUI 没开时你看不到窗口和任务列表，所以**第一次使用请手动启动一次**，确认下载正常。
4. **确认装好了**：命令行运行 `ghd --version`，应打印类似 `ghd (Ghost Downloader) 4.6.6`；运行 `ghd tasks` 应返回 `{"result": [...]}`。两条都正常，插件就能工作。

**没安装 / 没启动时会怎样**：

- 找不到 `ghd.exe`：药丸位置显示一行 `下载进度不可用 · 没找到 Ghost Downloader（ghd.exe）…`，并提示去装 GD 或设置 `GHD_BIN`。
- 一个任务都没有、`ghd` 正常：药丸按设计隐藏，不占输入框上方的位置；开始下载后自动出现。
- 插件**不会**替你启动下载，也不会自己下载任何东西；它显示的每一个任务都已经在 GD 里了。

### English

1. **Download and install Ghost Downloader** (Windows). Upstream repository: <https://github.com/XiaoYouChR/Ghost-Downloader-3> — take the installer from Releases. This plugin was verified against `ghd 4.6.6` (Ghost Downloader 3).
2. **Install to the default location** `%LOCALAPPDATA%\Programs\Ghost Downloader`. If you install elsewhere, set the environment variable `GHD_BIN` to the full path of `ghd.exe`, otherwise the plugin cannot find it.
3. **Start Ghost Downloader once** (double-click the app). It does not have to stay open afterwards: `ghd add` brings the app up when needed (verified here: after killing the process, `ghd add` spawned a new one and finished the download in about 1.4 s). But when the GUI is closed you cannot see the window or the task list, so **start it manually once** before your first download.
4. **Verify the installation**: run `ghd --version` and expect something like `ghd (Ghost Downloader) 4.6.6`; run `ghd tasks` and expect `{"result": [...]}`. When both work, the plugin works.

**What happens without it**:

- `ghd.exe` missing: the pill area shows `下载进度不可用 · 没找到 Ghost Downloader（ghd.exe）…` and tells you to install Ghost Downloader or set `GHD_BIN`.
- No tasks and a working `ghd`: the pill stays hidden by design; it appears as soon as a download starts.
- The plugin never starts a download and never downloads anything itself. Every task it shows already exists in Ghost Downloader.

## 界面预览 / Screenshots

### 中文

药丸就长在输入框正上方、与输入框同宽同中心：折叠时一行最多显示 3 个任务段加总进度 / 速度 / 剩余时间；展开时每个任务一行，行底色填充实时进度，右侧是「打开 / ⋯（打开文件夹、复制链接、取消或换源）」。

![药丸与输入框（展开态）](docs/shot-ghd-real-context.png)

![药丸区域](docs/shot-ghd-real-pill.png)

> 以上为本插件在 DSH 深色主题下的**真实运行截图**。截图时正在下载一个 2.9 GB 的大文件（100 MB / 2.9 GB · 3.4% · 1.7 MB/s · 剩余 27:34），旁边是几个已完成的小任务，用来同时展示「下载中」和「已完成」两种行状态；这些任务都是为截图临时创建的，截完即删。

### English

The pill sits directly above the composer, sharing its width and centre line: collapsed it shows up to three task chips plus overall progress / speed / ETA; expanded it lists one row per task, each row filled to its live progress, with open / ⋯ (open folder, copy link, cancel, switch mirror) on the right.

![Pill above the composer (expanded)](docs/shot-ghd-real-context.png)

![Pill area](docs/shot-ghd-real-pill.png)

> Real screenshots of the plugin running inside DSH (dark theme). The shot was taken while a 2.9 GB file was downloading (100 MB / 2.9 GB · 3.4% · 1.7 MB/s · ETA 27:34), with a few finished small tasks beside it to show both the downloading and the completed row states. Every task was created only for the shot and removed afterwards.

## 依赖 / Dependencies

- **Ghost Downloader**（含 `ghd` 命令行）— 必须，见上面的前置条件。/ **Ghost Downloader** with its `ghd` CLI — required, see Prerequisites above.
- **Windows** — 打开文件/文件夹使用 PowerShell（`open.ps1`）。/ **Windows** — opening files and folders uses PowerShell (`open.ps1`).

`ghd.exe` 查找顺序 / lookup order:

1. 环境变量 `GHD_BIN` / the `GHD_BIN` environment variable
2. `%LOCALAPPDATA%\Programs\Ghost Downloader\bin\ghd.exe`
3. `C:\Program Files\Ghost Downloader\bin\ghd.exe`
4. `C:\Program Files (x86)\Ghost Downloader\bin\ghd.exe`

任务库（用来取回下载链接，`ghd task` 不返回 url）/ task database, used to recover URLs: `%LOCALAPPDATA%\GhostDownloader\tasks.jsonl`（兼容 `%APPDATA%\GhostDownloader\tasks.jsonl`）。

## 安装 / Install

在 DSH 的「设置 → 插件」市场里搜索 `dsh-ghd-freedownload` 安装，或者 / search for `dsh-ghd-freedownload` in DSH “Settings → Plugins”, or:

```bash
npm i -D dsh-ghd-freedownload
```

装好后不需要额外配置，刷新界面即可看到药丸。/ No extra configuration: refresh the UI and the pill appears.

## 用法 / Usage

- 有任务时，输入框上方出现药丸，显示总进度、速度、剩余时间。/ With active tasks, a pill above the composer shows overall progress, speed and ETA.
- 点任务条目右侧的操作：打开文件 / 打开所在文件夹 / 复制下载链接 / 取消下载。/ Per-task actions: open file, open containing folder, copy link, cancel.
- **换源**：任务速度低于 200 KB/s 时，行内出现「换源」，把这些慢链接交给 AI，让 AI 去找更快的替代源。/ **Find a mirror**: below 200 KB/s a “换源” button appears; it hands the slow links to the AI so it can look for a faster source.

## 常见问题 / FAQ

**药丸不出现 / The pill does not appear**：先确认 Ghost Downloader 已安装、`ghd.exe` 能找到（需要时设 `GHD_BIN`），并且至少有一个任务；然后刷新界面。/ Make sure Ghost Downloader is installed, `ghd.exe` is found (set `GHD_BIN` if needed), and at least one task exists; then refresh.

**显示 0 个任务，但 GD 里明明有 / Zero tasks although Ghost Downloader shows some**：GD 的任务库路径被改过（便携版/换盘）。把 `tasks.jsonl` 放到上面列出的位置，或等 GD 版本更新。/ The task database lives somewhere else (portable build, different drive). Put `tasks.jsonl` where listed above, or wait for a Ghost Downloader update.

**点「打开文件」没反应 / Nothing happens on “open file”**：`open.ps1` 依赖 PowerShell，被组策略或杀软拦截时不会弹错，只在宿主日志里留一行。/ `open.ps1` needs PowerShell; when group policy or antivirus blocks it, nothing pops up — only a line in the host log.

**GD 没开着，还能下载吗 / Can it download while Ghost Downloader is closed?**：能。`ghd add` 会自动拉起 GD；只是桌面上看不到窗口。/ Yes. `ghd add` starts Ghost Downloader automatically; you just do not see its window.

## 工作原理 / How it works

| 文件 / File | 作用 / Role |
| --- | --- |
| `index.js` | 宿主半：注册 `GET /ghd-freedownload/tasks`、`POST /ghd-freedownload/action`、`POST /ghd-freedownload/open`，调用 `ghd` 的 JSON 输出，自己不下载任何东西。/ Host half: serves those routes by calling `ghd`, never downloads anything itself. |
| `client.js` | Web 客户端半：输入框上方的药丸 UI。/ Web client half: the pill UI above the composer. |
| `open.ps1` | 打开文件/文件夹并把 GD 窗口前置。/ Opens files and folders and raises the Ghost Downloader window. |

## 许可 / License

MIT


## 截图 / Screenshots

展开状态：进度、速度、剩余时间，以及换源 / 取消 / 已完成的文件操作。

![screenshot](assets/screenshot-1.png)
![screenshot](assets/screenshot-2.png)
![screenshot](assets/screenshot-3.png)
![screenshot](assets/screenshot-4.png)

## 更新日志

### 最新变更

- **1.5.7**（2026-12-14）任务被 Ghost Downloader 清掉后，点「从列表移除」不再报 `No task with ID`，按已达成处理并移除。
- **1.5.6**（2026-12-13）上架插件市场：`dsh.bundle`、图标、4 张截图。
- **1.5.5**（2026-12-13）维护发布，与 1.5.4 代码一致。

完整历史见 [CHANGELOG.md](CHANGELOG.md) 与 [Releases](https://github.com/mymofo/dsh-ghd-freedownload/releases)。
