# Changelog

## 1.5.4

- README 补上真实截图：已下载中的药丸（大窗口）与展开面板，替代纯文字说明
- 内容无代码改动，与 1.5.3 完全等价；仅文档与发布元数据更新

## 1.5.3

- 药丸宽度改为直接读取聊天输入卡片的真实像素宽度（`[data-composer-card]`），与聊天框严格同宽并水平居中对齐；窗口越宽不会再比聊天框宽出一截
- 读不到卡片时退回 `width:100% + max-width: var(--dsh-composer-card-max-width)`，与聊天框自身的宽度规则等价，同样不会溢出
- 修复 1.5.2 及以前「按所在容器的百分比算宽度」这个根因：药丸容器比聊天框容器更宽，百分比永远对不上

## 1.5.2

- 药丸宽度由输入框宽度的 85% 收到 80%，并以量到的输入框宽度再设一道像素上限，宽屏下也不会比输入框更宽
- 段数阈值随新的可用宽度重算，仍然 <430px 一段、<640px 两段

## 1.5.1

- 说明改写成中英双语，并新增「前置条件」章节：必须先安装并启动 Ghost Downloader（含默认安装路径、`GHD_BIN`、验证命令、没装时的表现）
- 找不到 `ghd.exe` 时给出可读提示（原来只会显示 `spawn ghd ENOENT`），提示去安装 GD 或设置 `GHD_BIN`
- 药丸在窄宽度下不再撑破容器：按量到的输入框宽度决定显示几段任务（<430px 一段，<640px 两段），剩下的折进「+N」；任务名、汇总文字、按钮都能正确收缩省略

## 1.5.0

首次公开发布（包名 `dsh-ghd-freedownload`，宿主名 `ghd-freedownload`）。

- 去掉写死的用户目录路径：`ghd.exe` 与 `tasks.jsonl` 改为按 `GHD_BIN` / `%LOCALAPPDATA%` / `%APPDATA%` / Program Files 顺序查找，可装在任何一台 Windows 机器上
- 补齐 npm 元信息：`files`、`engines`、`repository`、`author`、README、CHANGELOG、LICENSE
- 路由前缀由 `/ghd-progress/*` 改为 `/ghd-freedownload/*`，与包名一致

## 1.4.0

- 本地使用的版本：进度药丸、行内打开文件/文件夹、复制链接、取消下载、换源
