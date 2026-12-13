# dsh-ghd-freedownload

把 Ghost Downloader 的进度放进 DSH 输入框上方：文件名、进度、速度、剩余时间，一条药丸看清。

A Ghost Downloader progress pill above the DSH composer: name, percent, speed and ETA at a glance.

![紧凑药丸 · compact pill](assets/screenshot-1.png)
![多任务展开 · expanded](assets/screenshot-2.png)

## 更新日志 / Changelog

- **1.5.7**（12-14）任务被 GD 清掉后点「从列表移除」不再报错
- **1.5.6**（12-13）上架插件市场：`dsh.bundle`、图标、4 张截图
- **1.5.5**（12-13）维护发布，与 1.5.4 代码一致

*1.5.7 — removing a task that Ghost Downloader already dropped no longer errors. 1.5.6 — marketplace listing. 1.5.5 — maintenance release, same code as 1.5.4.*

[完整日志 / Full changelog →](CHANGELOG.md)

## 前置条件 / Prerequisites

先装并启动 Ghost Downloader（Windows）。插件不下载任何东西，只读它的任务、代你点按钮。默认装在 `%LOCALAPPDATA%\Programs\Ghost Downloader` 可直接识别；装在别处时设 `GHD_BIN` 指向 `ghd.exe`。

*Install and start Ghost Downloader first. The plugin downloads nothing — it reads tasks and clicks buttons for you. If GD lives outside the default folder, point `GHD_BIN` at `ghd.exe`.*

## 用法 / Usage

- 收起时一行：文件名 · 进度 · 速度 · 剩余时间；多任务显示 `+N`。
- 点开看全部任务与每个文件的进度。
- **换源**：慢了就点它，把「找一条更快的链接」交给 AI。
- **取消**：停止下载，不删文件。
- **完成态**：已完成的任务一直留着，直到点垃圾桶；垃圾桶只删记录不删磁盘文件。

*One-row summary; expand for every task. Switch-source hands "find a faster mirror" to the AI, cancel stops the download without deleting files, and finished rows stay until you remove them (record only).*

## 原理与限制 / How it works

每 1.5 秒读一次 `ghd tasks` 的 JSON，链接来自 `%LOCALAPPDATA%\GhostDownloader	asks.jsonl`。仅支持 Windows；GD 退出时药丸为空；换源依赖 AI 找到可用镜像。

*Polls `ghd tasks` every 1.5s and reads links from `tasks.jsonl`. Windows only; empty when GD is closed; switching sources depends on the AI finding a mirror.*

## 安装 / Install

左侧栏「插件市场」搜 `dsh-ghd-freedownload`；在「插件 → 已安装」里可禁用或移除。

*Search `dsh-ghd-freedownload` in the plugin marketplace; disable or remove it under Plugins → Installed.*

## License

MIT · [@mymofo](https://github.com/mymofo)
