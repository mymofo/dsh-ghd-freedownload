# 更新日志

> 约定：每个版本都必须列出全部改动；发版时把改动并入新版本号，文档 / 图标 / 截图这类修复也照记。

## 1.6.8 — 2026-12-28
- 兼容性：`engines.dsh` 从 `>=0.3.0-rc.1 <0.4.0` 扩展为 `>=0.3.0-rc.1 <0.5.0-0`，覆盖 DSH `0.4.0-rc.1`、`0.4.x` 与正式版 `0.4.0`，不包含 `0.5.x`；保留 `0.3.0-rc.1` 起的兼容下限。仅更新声明与文档，运行时逻辑不变。
- 分工：下载接管由 `dsh-dl-steward`（下载管家）负责；本插件保持可被下载管家自动停用，不与其同时抢占工具或下载拦截。
- 验证：新增发布元数据回归，校验版本、引擎范围与文档一致；在真实 DSH `0.4.0-rc.1` 内置 semver 下核对预发布与正式版的边界。

## 1.6.7 — 2026-12-18
- 修复：工具守卫（`tools.guard`）拦截下载/链接探测时，会话里会显示一长串面向模型的安全指令（「禁止在 shell/脚本中测试、探测、测速或下载链接（检测到下载命令）……」），末尾还拼接完整 URL，用户看到只像是「下载被禁止/出错了」，不明白该怎么做。现在每条拒绝只保留一句面向用户的中文说明：以「已拦截」开头，说明这条命令未执行或该链接不能当作网页读取，再给出下一步——改用 `ghd_download` 工具提交原始链接，由 Ghost Downloader 下载。不再向用户罗列 curl/HEAD/GET、shell/脚本等内部检测规则。
- 修复：uv 自动下载运行时/工具链的拦截使用单独文案（提醒先用 `ghd_download` 下载所需文件、再用本地路径），不再对命令里没有 URL 的情况提示「把 URL 原样交给 Ghost Downloader」。
- 修复：拒绝原因不再回显原始链接（可能带签名/令牌，长链接也会刷屏）；按 DSH 的 `tools.guard` 契约返回结构化拒绝 `{ reason, info: { name: 'dsh-ghd-freedownload Guard', code: 'GHD_TAKEOVER_REQUIRED', reason } }`，`reason` 仍是显示用短句。
- 测试：takeover 新增「提示简短、面向用户、不回显链接」用例并改为断言结构化拒绝，回归 7/7 通过；host 注册测试 1/1 通过。

## 1.6.6 — 2026-12-15
- 修复：总大小未知的任务（`ghd tasks` 返回 `progress: 0, fileSize: 0`，例如 GitHub archive 下载）药丸只显示 0%、没有速度、没有已下载字节。host 在有活动任务时会额外读取 Ghost Downloader 浏览器扩展的本地 WebSocket `task_snapshot`（`127.0.0.1:14370`，端口和配对 token 读 `UserConfig.json`；读不到时安静退回 `ghd tasks`），把 `receivedBytes` / `speed` 合并进任务；client 改用这两个字段显示已下载字节和速度，总大小未知时显示「下载中」而不是假百分数。已知总大小的任务沿用原百分比算法。
- 测试：新增 `test-live-progress.mjs` 对真实 GHD 活动任务验证 unknown-size 任务带上了 `receivedBytes` / `speed`；legacy migration 6 项、host registration 1 项、takeover 6 项复跑通过。

## 1.6.5 — 2026-12-15
- 修复强制下载接管漏拦：`uv python install`、`uv venv --python 3.13`、`uv tool install` / `uv tool run`、`uvx` 等会自行下载 Python 运行时或工具链的命令此前不被 `tools.guard` 拦截，结果绕过了 Ghost Downloader。现在这些命令会在执行前被拦并提示先用 `ghd_download` 下载，再解压用本地路径（如 `uv venv --python D:\tools\python\...\python.exe`）。
- 文档：系统提示与 README 明确「包管理器安装普通依赖」的豁免不包含下载独立运行时/工具链；`uv pip install` 普通依赖、以及指向本地已下载解释器的 `uv venv --python <本地路径>` 仍放行。
- 测试：takeover 回归补 uv 运行时/工具链拦截、本地路径放行与普通依赖放行。

## 1.6.4 — 2026-12-15
- 修复：profile 里残留的旧版手工 `insert: ghd-freedownload`（`name: dsh-ghd-freedownload`、`config: {}`）会在卸载/更新时触发 DSH 插件管理器的 `bundle-in-use`（“其他配置仍在使用这个组合包的组件”）。插件加载时自动清理这一条 legacy insert：仅当 `DSH_PROFILE_DIR` 的 `package.json` 依赖本包、且 insert 确实匹配本包并是空配置时才处理；写入前备份 `cordis.patch.yml.bak-ghdfreedownload-<时间>`，保留其他条目、注释与自定义配置。
- 修复：若此前失败的卸载已经从 `dsh.profile.bundles` 中移除了 `dsh-ghd-freedownload`，自动清理时会把该条目补回（先备份 `package.json.bak-ghdfreedownload-<时间>`），下次加载走正常 bundle 路径；重复调用幂等。
- 依赖：新增 `yaml@^2.9.1`（延迟加载；缺依赖不会阻塞插件主功能）；`package.json` 的 `files` 补 `legacy-profile-migration.js`。
- 测试：新增 `test-legacy-profile-migration.mjs` 6 项——正常清理并保留注释/其他条目、幂等、补回 bundles、自定义配置不删、非 profile 依赖不动、真实旧 profile 备份可清为有效 YAML。

## 1.6.3 — 2026-12-15
- 界面/图标：新增 DSH 插件图标（用户提供蓝底白色下载图标，512×512 WebP，`assets/icon.webp`），并同步更新 `assets/icon-180.png`；`package.json` 顶层声明 `"icon": "./assets/icon.webp"`，插件列表不再显示默认蓝点图标。功能无变化。

## 1.6.2 — 2026-12-15
- 修复：npm 发布物 `package.json` 版本字段遗留写成 `1.6.01`，导致安装后版本识别与 npm 上的 `1.6.1` 不一致。补齐为规范 semver 并重新发布 `1.6.2`，功能与 `1.6.1` 相同。

## 1.6.1 — 2026-12-15
- 功能：强制下载接管——新增 `ghd_download` 工具（批量提交 HTTP(S)/magnet/ed2k 链接，直接 `ghd add`，不探测不测速）、系统提示强约束（找到链接立即提交，禁止 curl/wget/iwr/irm/requests/fetch/测速/HEAD/GET/ghd probe/shell ghd add）、`tools.guard` 拦截 shell/run_code 探测命令与直链 `web_fetch`、DSH Desktop 外部 http(s) `dsh-desktop:file-save` 接管（blob/本地地址保留原逻辑）；`package.json` files 补 `takeover.js`。
- 功能：强制下载接管新增「用后清理」规则——下载的临时中间产物在智能体使用、应用、安装、解压或验证完成后，如用户未要求保留且不是最终交付物/运行依赖，必须直接删除下载原始文件及自建临时解压目录/中间文件并告知用户；界面「清理」不删除磁盘文件，guard 放行正常删除命令。
- 测试：新增 takeover 模块 6 项单测（工具参数校验/渲染、直链识别、guard 拦截与放行、Desktop 包装与恢复）及 host 注册 1 项测试。
- 修复：host 返回 `ok:false` 时，进行中与界面保留的任务行不再被空列表覆盖；错误按 8 秒退避重试且保留任务，恢复后清除错误并成功刷新。
- 修复：`ghd` 返回非 JSON 或 HTTP 失败时，读取不再抛 `SyntaxError`，改为显示「本地服务返回异常（HTTP 状态码）」并保留现有任务。
- 功能：失败任务也可以「换源」——行内按钮高亮可点，展开面板可点，发给 AI 的草稿带上失败原因并直接交给 Ghost Downloader 重新下载；已完成任务不提供换源。
- 修复：提醒 AI 的兜底通道先校验 `input.submit` 并等待其 Promise 结果，拒绝或缺失时明确提示，不再静默或误报成功。
- 修复：host 强制刷新会作废更早的普通轮询请求，动作完成后立即刷新不会复用旧结果；并发普通读取仍然合并。
- UI：进度填充补充 `role="progressbar"`、`aria-valuenow` / `aria-valuemin` / `aria-valuemax` / `aria-label`；「更多」按钮补充 `aria-haspopup` / `aria-expanded`；已完成但只有 taskId、没有文件名的任务不再显示「打开」按钮。
- 维护：新增 34 项客户端与 10 项 host 回归测试，覆盖错误保留与退避、非 JSON 响应、失败任务换源、AI 通知结果、强制作废旧请求、无障碍语义与无文件名保护。
- 修复：先开 DSH、后装 Ghost Downloader 时，插件把回退命令 `ghd` 永久缓存，必须重启 DSH 才能识别。现在只缓存真实存在的 `ghd.exe` 路径，找不到时每次调用都会重新扫描候选路径（含 `GHD_BIN`、LOCALAPPDATA 与 Program Files / Program Files (x86)）。
- 修复：只要有任务记录（例如保留的已完成行），host / ghd 的读取错误就完全不显示，只剩冻结的旧进度。现在头部显示警示 `!` 并带错误提示，展开后底部显示友好的错误行；无任务时的错误胶囊共用同一套文案（含 ghd 缺失提示）。
- 修复：折叠药丸把失败任务画成 100% / ✓。现在只有 completed 显示 ✓，failed 显示真实进度和「失败」，title 同步说明。
- 修复：药丸宽度未按槽位父容器收敛，卡片比槽位宽（窄窗口 / 侧栏展开）时会溢出；现在渲染时用 measure() 量到的槽位宽度限制药丸宽度，并清掉「药丸宽度 × 0.8」的旧逻辑：折叠段数按药丸的实际完整宽度计算；首次出现任务、药丸挂载后立即补测一次槽位，不再等 1.2 秒的定时器才收敛。
- 修复：`sendAction` 解析非 JSON 响应时把 `SyntaxError` 原文抛到界面；现在显示「操作失败（HTTP 状态码）」，网络异常走统一中文映射。`/action` 的「No task with ID」仅对 remove 按成功处理，pause / start 不再吞掉同一条错误。
- 修复：底部提示（toast / 操作失败）共用同一个计时器，新消息会重置旧计时器，避免上一条的定时清空把新消息提前抹掉；组件卸载时清理计时器。
- UI：读取错误的警示（无任务时的错误胶囊、有记录时头部的 `!` 和展开区错误行）现在显示 5 秒后自动隐藏；同一次故障的重复轮询失败不会反复弹出，恢复后再次出错会重新提示。底层错误状态保留用于退避重试与恢复。
- UI：存在已结束任务时，展开面板底部显示「界面保留了 N 条已结束任务」的清理提醒，头部垃圾桶按钮显示 `清理 N`（title 说明仅清理界面记录、不删除磁盘文件）；错误警示隐藏后清理提醒重新露出。
- UI：视觉与交互打磨——进度语义色（进行中蓝 / 已完成绿 / 失败红）同步到药丸环形、折叠段、展开行进度条与百分比；提高次要文字/按钮对比度，补齐按钮 hover / active / focus-visible / disabled 状态、细滚动条与 `prefers-reduced-motion` 兼容。
- UI：折叠态直接显示清理 toast 与错误提示；窄屏（< 520px）清理按钮收缩为垃圾桶+数字；头部支持 Tab 聚焦与 Enter / 空格展开收起，补 `aria-label`；展开面板不可用按钮改为真正的 `disabled`。
- 验证：新增 6 组 fake-React UI 回归（渲染与语义色、键盘展开、窄屏清理与折叠 toast、错误胶囊/头部警示 5 秒自动隐藏、失败/完成状态色、取消确认删除），并复跑 takeover 6 项与 host 1 项，全部通过。
- 文档：修正 package.json `description` 的乱码；修正 README 里 tasks.jsonl 路径被写成制表符的问题；README 的「取消」改为如实说明会删除未完成文件，「垃圾桶只删记录」限定为已完成任务；同步 1.6.1 更新日志。

<details>
<summary>1.6 之前的历史版本（1.5.x）</summary>

## 1.5.11 — 2026-12-15
- 修复：读取任务进度时不再把浏览器原始的 `signal is aborted without reason` 显示成错误。根因是前端 12 秒的请求超时比 host 的 20 秒还短，前端先 abort 了还在飞的请求；现在前端改为 25 秒才中止，host 先返回超时结果时显示「读取进度超时：Ghost Downloader 没有响应」，网络失败显示「无法连接本地服务，请稍后重试」，不再透出英文原始错误。
- 修复：一次请求的超时 / 中止只记一次失败（用 settled 挡住 abort 触发的 catch），迟到的回调不会重复计数或还原新请求的状态；连续 3 次失败才显示错误，之后按 8 秒退避重试。
- 修复：host 读取任务加 single-flight（并发的轮询 / 多标签复用同一次 ghd 调用），且只让较新的结果写缓存，ghd 变慢时不会再越堆越多进程。
- UI：错误提示条改为和输入框卡片同宽居中（读 `[data-composer-card]` 宽度，无卡片时回退 100% / `--dsh-composer-card-max-width`），圆角胶囊 + 警示 `!` 图标 + 单行省略，不再横跨整个槽位；正常进度药丸也用同一宽度约束，两者左右对齐。

## 1.5.10 — 2026-12-14
- 文档：README 的「更新日志 / Changelog」补齐 1.5.9、1.5.8，npm 包同步最新 README 与 CHANGELOG。

## 1.5.9 — 2026-12-14
- 修复：DSH 桌面端升级 / 刚刷新页面时，药丸可能先闪一下「下载进度不可用 · Failed to fetch」——host 半还没挂上路由。现在前两次请求失败当作「正在连接」，按正常节奏重试，连续 3 次失败才显示错误。
- `engines` 补上 `dsh: ">=0.3.0-rc.1 <0.4.0"`，适配 DSH 0.3.0-rc.2 的兼容性校验。

## 1.5.8 — 2026-12-14
- 修复安装：npm 包的 `files` 补上 `cordis.patch.yml`（1.5.6 起漏发导致安装校验 ENOENT 被拒）与 `screenshots.json`、`assets/` 截图目录。

## 1.5.7 — 2026-12-14
- 修复：任务在 Ghost Downloader 里已被清掉（GD 重启或清空历史）时，点「从列表移除」会弹出 `No task with ID ...` 红字。
- 现在这类「目标状态已存在」的情况按成功处理，行直接消失，不再显示 CLI 原始错误。
- 其他真实失败（权限、磁盘、文件占用）仍会如实报错。

## 1.5.6 — 2026-12-13
- 上架插件市场：补 `dsh.bundle` 与 `cordis.patch.yml`，加图标与 4 张截图。
- README 增截图段、安装方式与已知限制。

## 1.5.5 — 2026-12-13
- 维护发布：与 1.5.4 代码完全一致，用于验证发布流程（npm 与 Release 流水线）。

## 1.5.4 — 2026-12-12
- 新增「换源」：慢速时可点按钮把链接交给 AI 另找可用源。
- 支持多任务展开，一次看多个下载。
- 完成态操作行：打开文件 / 打开所在文件夹 / 复制链接 / 复制文件名 / 从列表移除。
- 深色模式适配（跟随 DSH 主题）。

## 1.5.0 — 2026-12-10
- 首个公开版本：输入框上方的下载药丸，显示进度、速度、剩余时间。

</details>
