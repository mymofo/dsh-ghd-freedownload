# dsh-ghd-freedownload

把 Ghost Downloader 的进度放进 DSH 输入框上方：文件名、进度、速度、剩余时间，一条药丸看清。

A Ghost Downloader progress pill above the DSH composer: name, percent, speed and ETA at a glance.

![紧凑药丸 · compact pill](assets/screenshot-1.png)
![多任务展开 · expanded](assets/screenshot-2.png)

## 更新日志 / Changelog

- **1.6.8**（12-28）兼容 DSH `0.4.x`：`engines.dsh` 扩展为 `>=0.3.0-rc.1 <0.5.0-0`，保留对 `0.3.0-rc.1` 起的兼容，并覆盖 `0.4.0` 预发布与正式版。下载接管由下载管家 `dsh-dl-steward` 负责，本包继续作为被接管时可停用的旧路线；本次仅调整兼容声明与文档。
- **1.6.7**（12-18）修复下载接管拦截时的提示让用户困惑：此前会话里会显示一整段面向模型的规则（含 shell/脚本、curl/HEAD/GET 等术语）并拼接完整链接，看起来像「下载被禁止/出错」。现在每条提示只保留一句：「已拦截」+ 是否执行/能否读取 + 下一步改用 `ghd_download` 提交原始链接；uv 自动下载运行时使用单独文案，不再出现没有 URL 却要求「把 URL 原样提交」的提示；不再回显可能带签名/令牌的原始链接，并以结构化拒绝（`GHD_TAKEOVER_REQUIRED`）交给宿主记录。
- **1.6.6**（12-15）修复总大小未知的任务（`ghd tasks` 返回 `progress: 0, fileSize: 0`，例如 GitHub archive）只显示 0%、没有速度、没有已下载字节的问题。host 在有活动任务时额外读取 Ghost Downloader 浏览器扩展的本地 WebSocket `task_snapshot`（`127.0.0.1:14370`，端口和配对 token 来自 `UserConfig.json`；不可用时安静退回），把 `receivedBytes` / `speed` 合并进任务；client 显示已下载字节与速度，未知总大小时显示「下载中」。已知总大小的任务沿用原百分比算法。
- **1.6.5**（12-15）修复强制下载接管漏拦：`uv python install`、`uv venv --python 3.13`、`uv tool install` / `uvx` 等会自行下载 Python 运行时或工具链，此前却不被 `tools.guard` 拦截，绕过了 Ghost Downloader。现在会被拦并提示把下载链接交给 `ghd_download`；系统提示 / README 说明「包管理器安装普通依赖」的豁免不包含运行时/工具链下载，`uv pip install` 普通依赖和指向本地解释器的 `uv venv --python <本地路径>` 仍放行。
- **1.6.4**（12-15）修复：旧 profile 若还留着 1.6 时代前的重复 `insert`（`id: ghd-freedownload`，`name: dsh-ghd-freedownload`，`config: {}`），会让 `bundle-in-use` 拦住卸载/更新。现在插件加载时会自动清理这一条空配置的 legacy insert（先备份 `cordis.patch.yml.bak-ghdfreedownload-*`）；若上次卸载失败已把本包从 `dsh.profile.bundles` 中移除，会一并补回并备份 `package.json`。不再需要用户手改 `cordis.patch.yml`。
- **1.6.3**（12-15）新增 DSH 插件图标（蓝底白色下载图标），同步更新 `assets/icon-180.png`；`package.json` 声明 `icon` 指向 `assets/icon.webp`，插件列表不再显示默认蓝点图标，功能无变化
- **1.6.2**（12-15）修复 npm 发布包 `package.json` 版本字段残留为 `1.6.01` 的问题，统一为规范 semver，功能与 1.6.1 相同
- **1.6.1**（12-15）修复后装/重装 GD 仍需重启 DSH、已有任务记录时错误完全不显示、失败任务在折叠药丸里显示成 ✓、超宽药丸溢出槽位、折叠段数按旧宽度过早收缩、操作失败透出英文原文、底部提示被旧计时器提前清空；错误警示 5 秒后自动隐藏，已结束任务增加界面清理提醒与「清理 N」按钮；修正 package.json 描述乱码与 README 路径/取消说明；读取 host / ghd 报错不再清空进行中/保留的任务并按 8 秒退避，非 JSON 或 HTTP 失败显示状态码，失败任务可换源（草稿附失败原因），补齐 AI 通知结果提示、无障碍语义与无文件名任务的「打开」保护；新增强制下载接管：`ghd_download` 工具、系统提示、shell/run_code/web_fetch 探测拦截，以及 DSH Desktop 外链 file-save 包装；下载的中间产物在智能体使用/安装完成后如无需保留须直接删除；UI 进一步打磨：进行中蓝 / 完成绿 / 失败红语义色贯通环形、折叠段、进度条与百分比，按钮补齐悬停/按下/禁用与键盘聚焦反馈，窄屏清理按钮收缩为图标+数字，折叠态可见清理 toast 与错误提示，头部支持 Tab + Enter/空格展开收起

<details>
<summary>1.6 之前的历史更新日志（1.5.x）</summary>

- **1.5.11**（12-15）修复误报 `signal is aborted without reason`：前端 25 秒才中止、host 读任务单飞防进程堆积；错误提示条改为与输入框同宽居中
- **1.5.10**（12-14）README 更新日志补齐到 1.5.9 / 1.5.8
- **1.5.9**（12-14）升级或刷新页面时的瞬时 `Failed to fetch` 不再误报；`engines.dsh` 适配 DSH 0.3.0-rc.2
- **1.5.8**（12-14）npm 包补全 `cordis.patch.yml` 与截图资源，修复安装 ENOENT
- **1.5.7**（12-14）任务被 GD 清掉后点「从列表移除」不再报错
- **1.5.6**（12-13）上架插件市场：`dsh.bundle`、图标、4 张截图

*1.5.11 — no more raw "signal is aborted without reason": the client waits 25s before aborting, the host single-flights task reads, and the error pill now matches the composer width and is centered. 1.5.10 — README changelog synced through 1.5.9/1.5.8. 1.5.9 — no more false "Failed to fetch" right after an upgrade or page reload; engines.dsh now covers DSH 0.3.0-rc.2. 1.5.8 — npm package now ships cordis.patch.yml and screenshot assets. 1.5.7 — removing a task already dropped by Ghost Downloader no longer errors. 1.5.6 — marketplace listing.*
</details>

**1.6.7** — fixes the confusing download-takeover denial shown in chat: it used to print a long model-directed rule list (shell/script, curl/HEAD/GET jargon) plus the full URL, reading like "downloads are forbidden / something failed". Each denial is now one sentence: what was blocked (and that nothing ran / the link was not read as a page) plus the next step — submit the original link through `ghd_download`. uv runtime/toolchain commands get a dedicated message that does not ask for a URL they don't contain; raw signed links are no longer echoed, and the denial is returned as a structured `GHD_TAKEOVER_REQUIRED` guard result.

**1.6.6** — fixes unknown-size downloads (`ghd tasks` returns `progress: 0, fileSize: 0`, e.g. GitHub archives) showing a frozen 0% with no speed or downloaded bytes. For active tasks the host also reads Ghost Downloader's local browser-extension WebSocket `task_snapshot` (`127.0.0.1:14370`; port and pair token from `UserConfig.json`; silently falls back when unavailable) and merges its `receivedBytes` / `speed` into the task. The client shows downloaded bytes and speed, and shows "downloading" instead of a fake percentage while the total is unknown. Known-size tasks keep the existing percentage logic.

**1.6.5** — closes a gap in the forced-download guard: uv commands that fetch their own Python runtime or toolchain (`uv python install`, `uv venv --python 3.13`, `uv tool install`, `uvx` / `uv tool run`) were not intercepted. `tools.guard` now blocks them and points to `ghd_download`; the prompt and README now say the package-manager allowance does not cover runtime/toolchain downloads. Normal dependency installs (`uv pip install`) and `uv venv --python <local-python-path>` are still allowed.

**1.6.4** — fixes a legacy duplicate `insert` (`id: ghd-freedownload`, `name: dsh-ghd-freedownload`, `config: {}`) in older profiles that blocked uninstall/update with `bundle-in-use`. On load the plugin now removes that empty legacy insert automatically (after backing up `cordis.patch.yml`); if a previous failed uninstall dropped this bundle from `dsh.profile.bundles`, it restores the entry and backs up `package.json`. No more manual `cordis.patch.yml` edits.

**1.6.3** — new DSH plugin icon (a white download glyph on blue), with a matching `assets/icon-180.png`; `package.json` now declares `icon` pointing to `assets/icon.webp`, replacing the default blue-dot icon in the plugin list. No functional change.

**1.6.2** — fixes the npm tarball `package.json` still declaring `1.6.01`; the manifest now uses canonical semver and functionality is unchanged from 1.6.1.

**1.6.1** — re-detects a newly installed ghd without restarting DSH, shows host/ghd errors even when task rows exist, marks failed tasks as failed instead of 100% ✓, clamps the pill to its slot width, folds only on the real width, maps raw action errors to friendly text, auto-hides error warnings after 5s, and adds a cleanup reminder plus "clean N" button for finished tasks; docs/description mojibake and cancel wording fixed. Host/ghd read errors now keep live and retained rows and retry after 8s; non-JSON or HTTP failures show an HTTP status instead of SyntaxError. Failed tasks can reroute (the AI draft includes the failure reason); completed tasks cannot. The AI-notify fallback awaits input.submit and reports failures; progress bars and the more button carry ARIA labels; completed rows without a filename hide Open. UI polish for 1.6.1 — semantic colors (blue running, green done, red failed) across ring, folded segments, row fills and percentages; better contrast plus hover/active/focus-visible/disabled states and reduced-motion support; compact trash-count button on narrow widths; cleanup toast and error notices visible while collapsed; the header is keyboard-focusable and toggles with Enter/Space.


[完整日志 / Full changelog →](CHANGELOG.md)

## 前置条件 / Prerequisites

先装并启动 Ghost Downloader（Windows）。进度药丸只读它的任务、代你点按钮；`ghd_download` 工具与 Desktop 保存接管只是把链接通过 `ghd add` 交给 Ghost Downloader 下载，不会自己直接下载。默认装在 `%LOCALAPPDATA%\Programs\Ghost Downloader`、`C:\Program Files\Ghost Downloader` 或 `C:\Program Files (x86)\Ghost Downloader` 可直接识别；装在别处时设 `GHD_BIN` 指向 `ghd.exe`。运行中安装或换了路径后会自动重新探测，无需重启 DSH。

*Install and start Ghost Downloader first. The progress pill only reads tasks and clicks buttons for you; the `ghd_download` tool and Desktop save takeover merely hand links to Ghost Downloader via `ghd add`. It auto-detects GD under `%LOCALAPPDATA%\Programs\Ghost Downloader` and `C:\Program Files` (`Program Files (x86)` too); if GD lives elsewhere, point `GHD_BIN` at `ghd.exe`. A newly installed path is picked up on the next call — no DSH restart needed.*

## 用法 / Usage

- 收起时一行：文件名 · 进度 · 速度 · 剩余时间；多任务显示 `+N`。
- 点开看全部任务与每个文件的进度。
- **换源**：慢速或失败时点它，把「找一条更快的链接 / 重新下载」交给 AI；失败任务的请求会附上失败原因，已完成的任务不需要换源。
- **取消**：停止并移除任务，同时删除它已下载的文件（`ghd remove --delete-files`）。
- **完成态**：已完成的任务一直留着，直到点垃圾桶、点头部的「清理 N」或「从列表移除」；这些入口只清界面记录，不删磁盘文件。有已结束任务时，展开面板底部会提醒界面保留的记录数。
- **错误警示**：无任务时的错误胶囊、有记录时头部的 `!` 与展开区错误行，显示 5 秒后自动隐藏；同一次故障不会反复弹出，恢复后再次出错会重新提示。
- **界面反馈**：进行中为蓝色、已完成为绿色、失败为红色（环形进度、折叠段与展开行进度条一致）；按钮有悬停 / 按下 / 键盘聚焦反馈，不可用操作置灰禁用。窄屏时头部清理按钮收缩为垃圾桶 + 数量；折叠状态下清理或报错提示也会显示一行，不会静默。

*One-row summary; expand for every task. Switch-source hands "find a faster mirror" to the AI for slow tasks, or "retry via a working link" for failed tasks (the failure reason is included); completed tasks do not offer it. Cancel stops and removes a task and deletes its downloaded files; completed rows stay until you remove them with the trash button, the header "clean N" button, or "Remove from list" (record only, files kept). Finished tasks show a cleanup reminder at the bottom of the expanded panel. Error warnings (empty-state pill, header `!`, expanded error line) auto-hide after 5s and reappear only after recovery and a new failure.*

## 强制下载接管 / Forced download takeover

- **AI 下载统一入口**：插件注册工具 `ghd_download({ urls: [...], folder?, name?, headers?, conflict? })`，支持一次多个 HTTP(S)/magnet/ed2k 链接；立即调用 `ghd add` 并返回任务 ID，不探测、不测速。
- **系统提示强约束**：告诉智能体任何下载任务只要找到下载链接就必须立刻调用 `ghd_download`；禁止先用 curl / wget / Invoke-WebRequest / iwr / irm / Python requests / Node fetch / 测速 / HEAD/GET 判断链接，也禁止 `ghd probe` 和直接 shell `ghd add`。
- **工具守卫**：`tools.guard` 在 bash / pwsh / run_code 等执行前拦截典型的下载、探测、测速命令；`web_fetch` 访问直链（带文件扩展名或 GitHub release 等下载特征）会被拒绝并提示改用 `ghd_download`。普通网页读取、包管理器安装普通依赖、git clone 不拦截；但 `uv python install`、`uv venv --python 3.13`、`uv tool install` / `uvx` 等会自动下载 Python 运行时/工具链的命令会被拦截（要求改用 `ghd_download`，用本地 Python 路径时才放行）。拒绝提示是一句面向用户的「已拦截」说明（不回显原始链接），并带结构化错误标识 `GHD_TAKEOVER_REQUIRED`。
- **DSH Desktop 接管**：在 Electron 宿主中包装 `dsh-desktop:file-save`，DSH 内置浏览器/文件卡片要直接保存外部 http(s) 链接时强制改走 Ghost Downloader；`blob:`、data、localhost 等仍由原逻辑处理。保存完成返回实际路径，失败/取消正确回传。
- **用后清理**：下载文件如果只是中间产物（安装包、解压包、临时模型、测试样本等），智能体在完成使用、应用、安装、解压或验证后，只要用户没有明确要求保留、也不是最终交付物或运行依赖，必须直接删除下载的原始文件以及为使用它创建的临时解压目录/中间文件（如 `Remove-Item` / `rm`），并告知用户已清理。用户要求保留的成果、已安装到程序目录的文件、正在运行的程序依赖不要删除。界面「清理」只清记录，不删除磁盘文件。
- **边界**：只拦截能识别的命令/直链；加密、编码或自定义脚本内构造的请求不一定能静态识别；非 Electron 环境自动跳过 Desktop 包装。

*The plugin registers `ghd_download`, injects a hard system-prompt rule, guards typical shell/run_code probing commands, rejects direct-download `web_fetch` calls, and wraps DSH Desktop's external http(s) file-save IPC to route through Ghost Downloader. Ordinary page fetches, package installs and git clones are allowed; however uv commands that fetch their own Python runtime or toolchain (`uv python install`, `uv venv --python 3.13`, `uv tool install`, `uvx`) are blocked, while `uv pip install` and local-interpreter paths remain allowed; blob/local URLs keep the original behavior. Downloaded files that are only intermediate artifacts must be deleted directly after use/install/verification unless the user asked to keep them, they are the final deliverable, or they are runtime dependencies.*

## 原理与限制 / How it works

每 1.5 秒读一次 `ghd tasks` 的 JSON（没有活动任务时 5 秒一次，连续失败后 8 秒重试），链接来自 `%LOCALAPPDATA%\GhostDownloader\tasks.jsonl`。有活动任务时还会只读连接 Ghost Downloader 浏览器扩展的本地 WebSocket（`127.0.0.1:14370`，端口 / 配对 token 来自 `UserConfig.json`）取 `task_snapshot`：`ghd tasks` 在总大小未知时只给 `progress: 0, fileSize: 0`，而快照里有 `receivedBytes` 和 `speed`；快照不可用时安静退回原有行为。仅支持 Windows；GD 无响应或 ghd 不可用时显示错误（已有任务记录时头部会出现警示 `!`，展开可见原因；警示显示 5 秒后自动隐藏）；换源依赖 AI 找到可用镜像。

*Polls `ghd tasks` every 1.5s (5s when idle, 8s after repeated failures) and reads links from `%LOCALAPPDATA%\GhostDownloader\tasks.jsonl`. While tasks are active it also opens a read-only local WebSocket to Ghost Downloader's browser-extension service (`127.0.0.1:14370`, port and pair token from `UserConfig.json`) for a `task_snapshot`: `ghd tasks` reports `progress: 0, fileSize: 0` when the total is unknown, whereas the snapshot carries `receivedBytes` and `speed`. If the snapshot is unavailable the plugin silently falls back. Windows only; GD/ghd problems are shown as an error (a `!` in the header when task rows exist, with details on expand; the warning auto-hides after 5s); switching sources depends on the AI finding a mirror.*

## 安装 / Install

左侧栏「插件市场」搜 `dsh-ghd-freedownload`；在「插件 → 已安装」里可禁用或移除。

*Search `dsh-ghd-freedownload` in the plugin marketplace; disable or remove it under Plugins → Installed.*

### 旧版重复挂载自动清理 / Automatic legacy-insert cleanup

若从较早的 1.6 版本升级，profile 的 `cordis.patch.yml` 里可能还留着手工写的 `insert: ghd-freedownload` 行，与插件包自带的 `cordis.patch.yml` 重复；DSH 插件管理器会因此报「其他配置仍在使用这个组合包的组件」。**1.6.4 起无需手动删配置**：插件启动时会只移除这一条 `config: {}` 的 legacy insert，并把原文件备份为 `cordis.patch.yml.bak-ghdfreedownload-<时间>`。若此前失败的卸载已经从 `dsh.profile.bundles` 移除了 `dsh-ghd-freedownload`，还会把该项补回（同时备份 `package.json`）。有自定义 config 的 insert、其他插件条目和注释都不会被改动。

*If your profile still has the old manual `insert: ghd-freedownload` row alongside the bundle's own row, DSH can refuse to remove/update it with “bundle-in-use”. Since 1.6.4 the plugin removes only that empty-config legacy row at load (backing up the original file) and restores `dsh.profile.bundles` if a failed uninstall had dropped it. Custom-configured rows are left untouched.*

## License

MIT · [@mymofo](https://github.com/mymofo)
