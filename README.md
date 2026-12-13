# dsh-ghd-freedownload

把 Ghost Downloader 的下载进度放进 DSH：输入框上方一条药丸，显示文件名、进度、速度、剩余时间；支持多任务展开、换源、取消、打开文件。

A progress pill for Ghost Downloader inside DSH: name, progress, speed and ETA above the composer, with multi-task expand, switch-source, cancel and open-file actions.

## 更新日志

- **1.5.7**（2026-12-14）任务被 Ghost Downloader 清掉后，点「从列表移除」不再报 `No task with ID`，按已达成处理并移除。
- **1.5.6**（2026-12-13）上架插件市场：`dsh.bundle`、图标、4 张截图。
- **1.5.5**（2026-12-13）维护发布，与 1.5.4 代码一致。

完整历史见 [CHANGELOG.md](CHANGELOG.md) 与 [Releases](https://github.com/mymofo/dsh-ghd-freedownload/releases)。

## 截图

![紧凑药丸](assets/screenshot-1.png)
![多任务展开](assets/screenshot-2.png)
![换源请求](assets/screenshot-3.png)
![完成态操作](assets/screenshot-4.png)

## 前置条件

先安装并启动 [Ghost Downloader](https://github.com/XiaoYouChR/Ghost-Downloader-3)（Windows）。插件不下载任何东西，只是读它的任务、代你点按钮。

装在默认位置 `%LOCALAPPDATA%\Programs\Ghost Downloader` 可直接识别；装在别处时设置环境变量 `GHD_BIN` 指向 `ghd.exe` 的完整路径。

## 安装

左侧栏「插件市场」搜 `dsh-ghd-freedownload`，或 `dsh plugin add dsh-ghd-freedownload`。

## 用法

- 药丸默认收成一行：文件名 · 进度 · 速度 · 剩余时间，多于一个任务时显示 `+N`。
- 点开可看全部任务与每个文件的进度。
- **换源**：速度慢时点一下，把「找一条更快的可用链接」交给 AI，找到后直接交给 Ghost Downloader。
- **取消**：停止下载（不删文件）。
- **完成态**：已完成的任务会一直留在列表里，直到你点垃圾桶；垃圾桶只删记录，不删磁盘文件。
- 操作行：打开文件 / 打开所在文件夹 / 复制链接 / 复制文件名 / 从列表移除。

## 原理

每 1.5 秒读一次 `ghd tasks` 的 JSON；链接来自 `%LOCALAPPDATA%\GhostDownloader\tasks.jsonl`。插件不接管下载，也不改 Ghost Downloader 的任何设置。

## 限制

- 只支持 Windows。
- 需要 Ghost Downloader 正在运行；GD 退出时药丸会显示为空。
- 换源依赖 AI 能找到可用镜像；找不到会在对话里说明原因。

## License

MIT
