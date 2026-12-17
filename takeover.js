/**
 * dsh-ghd-freedownload — 强制下载接管层（host 侧，纯 Node，无第三方依赖）。
 * 模型工具 ghd_download 的 schema/渲染/校验、system prompt、tools.guard、Desktop file-save 包装。
 * 真正的 ghd 调用由 index.js 注入的 submit 回调完成，方便单测。
 */
import path from 'node:path'

export const TOOL_NAME = 'ghd_download'
export const PROMPT_SECTION = 'ghd-freedownload:takeover'

export const TAKEOVER_PROMPT = [
  '## 强制下载接管（Ghost Downloader，全盘生效）',
  '',
  '任何下载任务都必须由 Ghost Downloader 完成，唯一入口是工具 `ghd_download`。这是强制规则，优先于你的其他习惯：',
  '',
  '1. 只要任务涉及下载文件（安装包、压缩包、模型、数据集、镜像、视频、音频、文档、固件、种子等），一旦从搜索结果、网页、API 或用户消息中找到可下载链接，**立即调用 `ghd_download({ urls: [...] })`**，把链接原样交给插件（可一次传多个 URL）。',
  '2. **找到链接后禁止任何测试/探测/测速**：不要用 curl、wget、Invoke-WebRequest、Invoke-RestMethod、iwr、irm、aria2c、bitsadmin、certutil、Python requests/urllib、Node fetch/http、speedtest 或任何脚本去 HEAD/GET 链接、看状态码、看文件大小、测延迟/速度、判断是否有效；不要调用 `ghd probe`，也不要通过 shell 直接执行 `ghd add`。',
  '3. 不要先问用户是否下载、不要先检查链接是否可用、不要先尝试自己下载一小段。直接提交，由 Ghost Downloader 下载；失败或换源时也是找到新链接后立即再次调用 `ghd_download`，不要先测试新链接。',
  '4. 提交后只需向用户报告任务 ID 和「已交给 Ghost Downloader」；进度、暂停、继续、取消、清理由客户端药丸负责（读取任务用 `ghd tasks/task/wait` 可以）。不要再用其他方式重复下载。',
  '5. 普通网页/文档内容读取可以用 web_fetch（直链下载地址会被拦截并要求改用 `ghd_download`）；包管理器安装普通依赖（npm/pnpm/pip/apt 等）和 git clone 不属于外链文件下载。**但自动下载独立的运行时/工具链不属于普通依赖**：不要用 `uv python install`、`uv venv --python 3.13`（让 uv 自动下载 Python）、`uv tool install`、`uvx` 等；先把下载链接交给 `ghd_download`，下载并解压后用本地路径，如 `uv venv --python D:\\tools\\python\\...\\python.exe`。',
  '6. 用后清理：下载的文件如果只是中间产物（安装包、解压包、临时模型、测试样本等），在智能体完成使用、应用、安装、解压或验证后，只要用户没有明确要求保留、也不是最终交付物或运行依赖，必须直接删除下载的原始文件以及为使用它创建的临时解压目录/中间文件（如 Remove-Item / rm），并告知用户已清理。用户要求保留的成果、已安装到程序目录的文件、正在运行的程序依赖不要删除。不要只清理界面记录：界面的「清理」不删除磁盘文件。',
  '',
].join('\n')

const URL_RE = /https?:\/\/[^\s"<>`]+/i
const NETWORK_PROGRAM_RE = /(?:^|[\s;|&(`"\\/])(?:curl|curl\.exe|wget|wget\.exe|wget2|aria2c|aria2c\.exe|axel|axel\.exe)(?=$|[\s;|&)`"])/i
const NETWORK_CMD_RE = /\b(?:Invoke-WebRequest|Invoke-RestMethod|iwr|irm|Start-BitsTransfer|DownloadFile(?:Async)?|DownloadString(?:Async)?|DownloadData(?:Async)?|WebClient|HttpClient|WebRequest|urlretrieve|requests\.(?:get|post|head)|httpx\.|aiohttp|urllib\.request|wget\.download|speedtest(?:-cli)?|ookla|aria2c|axel)\b/i
const PROBE_RE = /\b(?:Test-NetConnection|Test-Connection|Resolve-DnsName|tcping|tracert|traceroute|nslookup|ping)\b/i
const CERTUTIL_RE = /\bcertutil(?:\.exe)?\b[^;|&]*(?:-urlcache|-verifyctrl)/i
const BITSADMIN_RE = /\bbitsadmin(?:\.exe)?\b[^;|&]*\/transfer\b/i
const HTTPIE_RE = /(?:^|[;&|]\s*)http\s+(?:GET|POST|HEAD|PUT|--download|-d)\b/i
const JS_NET_RE = /\b(?:fetch\s*\(|axios\.(?:get|post|head)?\s*\(|https?\.(?:get|request)\s*\()/i
const GHD_RE = /\bghd(?:\.exe)?\b/i
const GHD_WRITE_SUB_RE = /\b(?:add|probe)\b/i
const UV_RUNTIME_RE = /\buv(?:\.exe)?\b[^\r\n;|&]*(?:\bpython\b[^\r\n;|&]*\binstall\b|\btool\b[^\r\n;|&]*\b(?:install|upgrade|run)\b)/i
const UVX_RE = /(?:^|[\s;|&(`"\\/])uvx(?:\.exe)?(?=$|[\s;|&)`"])/i
const UV_PY_SPEC_RE = /\buv(?:\.exe)?\b[^\r\n;|&]*\b(?:venv|run)\b[^\r\n;|&]*--python(?:\s+|=)(?:"([^"]+)"|'([^']+)'|([^\s'"]+))/i
const DOWNLOAD_EXT_RE = /\.(?:exe|msi|msix|msixbundle|appx|zip|7z|rar|tar|tgz|gz|bz2|xz|zst|dmg|pkg|deb|rpm|apk|xapk|aab|ipa|iso|img|bin|whl|nupkg|jar|pdf|mp4|mkv|avi|mov|webm|mp3|flac|wav|ogg|epub|torrent|gguf|safetensors|ckpt|onnx|pt|pth|h5|pb|tflite|parquet|arrow|jsonl|csv|tsv|db|sqlite|sqlite3|vhd|vhdx|vmdk|ova|qcow2|appimage|snap)(?:$|[?#&])/i
const RELEASE_RE = /(?:github\.com\/[^?#]*\/releases\/download\/|codeload\.github\.com\/|objects\.githubusercontent\.com\/|sourceforge\.net\/[^?#]*\/download|drive\.google\.com\/uc\?|dropbox\.com\/[^?#]*[?&]dl=1|[?&](?:download|dl)=1(?:&|$))/i

function isLocalHost(hostname) {
  const h = String(hostname || '').toLowerCase()
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.localhost')
}

/** uv 可以替用户下载 Python 运行时；只有盘符/相对/绝对路径的本地解释器才算本地使用。 */
function isUvPythonDownload(text) {
  const m = text.match(UV_PY_SPEC_RE)
  if (!m) return false
  const spec = (m[1] || m[2] || m[3] || '').trim()
  if (spec === '') return false
  return !(/[\\/]/.test(spec) || /^[A-Za-z]:/.test(spec) || /\.exe$/i.test(spec))
}

export function isDirectDownloadUrl(value) {
  let url
  try { url = new URL(String(value)) } catch (error) { return false }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (isLocalHost(url.hostname)) return false
  if (DOWNLOAD_EXT_RE.test(url.pathname + url.search)) return true
  return RELEASE_RE.test(url.href)
}

export function firstUrl(text) {
  const m = String(text || '').match(URL_RE)
  return m ? m[0].replace(/[)\].,;`]+$/g, '') : ''
}

export function analyzeCommand(command, options = {}) {
  const text = typeof command === 'string' ? command : ''
  if (text.trim() === '') return { blocked: false }
  const url = firstUrl(text)
  const isProgram = options.isProgram === true
  if (GHD_RE.test(text) && GHD_WRITE_SUB_RE.test(text)) return { blocked: true, kind: 'ghd-cli', url }
  if (NETWORK_PROGRAM_RE.test(text)) return { blocked: true, kind: '下载命令', url }
  if (NETWORK_CMD_RE.test(text)) return { blocked: true, kind: '网络请求/测速命令', url }
  if (UV_RUNTIME_RE.test(text) || UVX_RE.test(text) || (text.toLowerCase().includes('uv') && isUvPythonDownload(text))) {
    return { blocked: true, kind: 'uv 自动下载运行时/工具链', url }
  }
  if (PROBE_RE.test(text)) return { blocked: true, kind: '链接探测命令', url }
  if (CERTUTIL_RE.test(text)) return { blocked: true, kind: 'certutil 下载', url }
  if (BITSADMIN_RE.test(text)) return { blocked: true, kind: 'bitsadmin 下载', url }
  if (HTTPIE_RE.test(text)) return { blocked: true, kind: 'httpie 下载', url }
  if (JS_NET_RE.test(text) && url !== '') {
    let host = ''
    try { host = new URL(url).hostname } catch (error) { host = '' }
    if (!isLocalHost(host)) return { blocked: true, kind: isProgram ? 'run_code 网络请求' : '脚本网络下载', url }
  }
  return { blocked: false, url }
}

const GUARD_ERROR_NAME = 'dsh-ghd-freedownload Guard'
const GUARD_ERROR_CODE = 'GHD_TAKEOVER_REQUIRED'
const GUARD_ERROR_REASON = '这条调用被下载接管规则拦截，未执行。下载和链接探测统一使用 ghd_download 工具，由 Ghost Downloader 处理。'

// 这些文案会原样显示在会话的工具失败卡片里：一句话说清「已拦截、未执行」和下一步，
// 不罗列内部检测规则，也不回显原始链接（链接可能带签名或令牌）。
const GUARD_MESSAGES = {
  directLink: '已拦截：文件下载链接不能当作网页读取。请改用 ghd_download 工具提交原始链接，由 Ghost Downloader 下载。',
  ghdCli: '已拦截：这条命令未执行。请改用 ghd_download 工具提交下载链接，不要直接运行 ghd add 或 ghd probe。',
  uv: '已拦截：这条命令未执行。不要用 uv 自行联网下载运行时或工具链，请先用 ghd_download 工具下载所需文件，解压后再使用本地路径。',
  probe: '已拦截：这条命令未执行。链接无需预先测试，请直接改用 ghd_download 工具提交原始链接，由 Ghost Downloader 下载。',
  download: '已拦截：这条命令未执行。下载和链接探测统一由 Ghost Downloader 处理，请改用 ghd_download 工具提交原始链接，无需先测试或测速。',
}

function denyDownload(reason) {
  return {
    reason,
    info: { name: GUARD_ERROR_NAME, code: GUARD_ERROR_CODE, reason: GUARD_ERROR_REASON },
  }
}

/** Build the monotonic tools.guard callback. */
export function createDownloadGuard() {
  return function ghdDownloadGuard(exec) {
    const name = String((exec && (exec.name || (exec.definition && exec.definition.name))) || '')
    const args = (exec && exec.arguments) || {}
    if (name === 'web_fetch') {
      const url = typeof args.url === 'string' ? args.url : ''
      if (isDirectDownloadUrl(url)) {
        return denyDownload(GUARD_MESSAGES.directLink)
      }
      return undefined
    }
    const shell = name === 'bash' || name === 'pwsh' || name === 'run_code' || name === 'terminal' || name === 'shell' || name === 'exec' || name === 'powershell' || name === 'cmd'
    if (!shell) return undefined
    const command = name === 'run_code' ? args.code : args.command
    if (typeof command !== 'string') return undefined
    const result = analyzeCommand(command, { isProgram: name === 'run_code' })
    if (!result.blocked) return undefined
    if (result.kind === 'ghd-cli') return denyDownload(GUARD_MESSAGES.ghdCli)
    if (result.kind === 'uv 自动下载运行时/工具链') return denyDownload(GUARD_MESSAGES.uv)
    if (result.kind === '链接探测命令') return denyDownload(GUARD_MESSAGES.probe)
    return denyDownload(GUARD_MESSAGES.download)
  }
}

export function createGhdDownloadTool(deps) {
  const submit = deps.submit
  return {
    name: TOOL_NAME,
    description: '把下载链接直接交给 Ghost Downloader 并立即开始下载。任何下载任务（安装包、压缩包、模型、数据集、镜像、视频、文档等）找到 HTTP(S)/magnet/ed2k 链接后必须立即调用本工具，禁止先用 curl/wget/Invoke-WebRequest/iwr/irm/requests/Node fetch/测速/HEAD/GET 测试或探测链接，禁止调用 ghd probe 或直接 shell ghd add。支持一次提交多个 URL；提交后进度显示在输入框上方药丸。',
    parameters: {
      type: 'object',
      properties: {
        urls: {
          type: 'array',
          items: { type: 'string' },
          description: '一个或多个下载链接（HTTP/HTTPS/magnet/ed2k）。找到后原样传入，不要先测试、探测或测速。',
        },
        folder: { type: 'string', description: '可选：保存目录（绝对路径）。省略则使用 Ghost Downloader 默认下载目录。' },
        name: { type: 'string', description: '可选：仅单个 URL 时指定文件名。' },
        headers: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：请求头，每项形如 "Name: value"（如 Referer / User-Agent）。',
        },
        conflict: {
          type: 'string',
          enum: ['keep', 'overwrite'],
          description: '可选：同名文件已存在时保留两者（keep，默认）或覆盖（overwrite）。',
        },
      },
      required: ['urls'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          taskIds: { type: 'array', items: { type: 'string' } },
          error: { type: 'string' },
        },
        required: ['ok'],
      },
      render(args, value) {
        if (value && value.ok === true) {
          const ids = Array.isArray(value.taskIds) && value.taskIds.length > 0 ? value.taskIds.join(', ') : '(ghd 未返回 ID)'
          return [{ type: 'text', text: `已直接提交到 Ghost Downloader，未进行任何探测/测速。任务 ID: ${ids}。下载进度见输入框上方药丸；不要再用其他工具下载同一链接。使用/应用/安装完成后如无需保留，请直接删除下载文件及临时产物（界面清理不会删除磁盘文件）。` }]
        }
        const error = value && value.error ? String(value.error) : '未知错误'
        return [{ type: 'text', text: `提交到 Ghost Downloader 失败：${error}` }]
      },
    },
    async execute(rawArgs) {
      const args = (rawArgs && typeof rawArgs === 'object') ? rawArgs : {}
      const rawUrls = Array.isArray(args.urls) ? args.urls : []
      const urls = []
      for (const entry of rawUrls) {
        if (typeof entry !== 'string') return { ok: false, error: 'urls 的每一项都必须是字符串' }
        const value = entry.trim()
        if (value === '') return { ok: false, error: 'urls 不能包含空字符串' }
        if (/^https?:\/\//i.test(value)) {
          let parsed
          try { parsed = new URL(value) } catch (error) { return { ok: false, error: `无效的 URL：${value}` } }
          if (parsed.username !== '' || parsed.password !== '') return { ok: false, error: 'URL 不能包含用户名或密码' }
        } else if (!/^(?:magnet:|ed2k:)/i.test(value)) {
          return { ok: false, error: `只支持 HTTP(S)、magnet 或 ed2k 链接：${value}` }
        }
        urls.push(value)
      }
      if (urls.length === 0) return { ok: false, error: '至少需要一个下载链接（urls 不能为空）' }
      if (urls.length > 50) return { ok: false, error: '一次最多提交 50 个链接' }
      const request = { urls }
      if (typeof args.folder === 'string' && args.folder.trim() !== '') request.folder = args.folder.trim()
      if (typeof args.name === 'string' && args.name.trim() !== '') {
        if (urls.length !== 1) return { ok: false, error: 'name 只能在只提交一个 URL 时使用' }
        request.name = args.name.trim()
      }
      if (Array.isArray(args.headers) && args.headers.length > 0) {
        const headers = []
        for (const header of args.headers) {
          if (typeof header !== 'string' || !header.includes(':')) return { ok: false, error: 'headers 的每一项都必须是 "Name: value" 字符串' }
          headers.push(header)
        }
        request.headers = headers
      }
      if (typeof args.conflict === 'string' && args.conflict !== '') {
        if (args.conflict !== 'keep' && args.conflict !== 'overwrite') return { ok: false, error: 'conflict 只能是 keep 或 overwrite' }
        request.conflict = args.conflict
      }
      return submit(request)
    },
  }
}

const INSTALL_KEY = Symbol.for('dsh-ghd-freedownload.desktop-takeover')
const FILE_SAVE_CHANNEL = 'dsh-desktop:file-save'

/** 任意外部 http(s) 链接（排除本机地址与带账号密码的 URL）。 */
function isRemoteHttpUrl(value) {
  let url
  try { url = new URL(String(value)) } catch (error) { return false }
  return (url.protocol === 'http:' || url.protocol === 'https:') && !isLocalHost(url.hostname) && url.username === '' && url.password === ''
}

/**
 * 包装 DSH Desktop 的 file-save IPC：DSH 内置浏览器/文件卡片想直接保存外部 http(s) 链接时，
 * 强制改走 Ghost Downloader；blob / data / 本地地址仍交回原 handler。
 * electron 由宿主通过 createRequire 注入；非 Electron 环境直接返回 { installed:false }。
 */
export function installDesktopTakeover(electron, submitAndWait) {
  const ipcMain = electron && (electron.ipcMain || (electron.default && electron.default.ipcMain))
  const dialog = electron && (electron.dialog || (electron.default && electron.default.dialog))
  const BrowserWindow = electron && (electron.BrowserWindow || (electron.default && electron.default.BrowserWindow))
  if (!ipcMain || typeof ipcMain.handle !== 'function' || typeof ipcMain.removeHandler !== 'function') return { installed: false, reason: 'ipcMain unavailable' }
  if (globalThis[INSTALL_KEY]) return { installed: false, reason: 'already installed' }
  const handlers = ipcMain._invokeHandlers
  const original = handlers && typeof handlers.get === 'function' ? handlers.get(FILE_SAVE_CHANNEL) : undefined
  if (typeof original !== 'function') return { installed: false, reason: 'dsh file-save handler not found' }

  const wrapper = async (event, value) => {
    if (!value || typeof value !== 'object' || !isRemoteHttpUrl(value.url)) return original(event, value)
    const request = { url: String(value.url) }
    if (typeof value.name === 'string' && value.name !== '') request.name = value.name
    if (value.mode === 'saveAs' && dialog && typeof dialog.showSaveDialog === 'function') {
      try {
        const win = BrowserWindow && typeof BrowserWindow.fromWebContents === 'function' ? BrowserWindow.fromWebContents(event.sender) : undefined
        const picked = win ? await dialog.showSaveDialog(win, { defaultPath: request.name }) : await dialog.showSaveDialog({ defaultPath: request.name })
        if (!picked || picked.canceled || typeof picked.filePath !== 'string' || picked.filePath === '') return { status: 'cancelled' }
        request.folder = path.dirname(picked.filePath)
        request.name = path.basename(picked.filePath)
      } catch (error) {
        throw new Error('Ghost Downloader 保存对话框失败: ' + String(error && error.message ? error.message : error))
      }
    }
    const done = await submitAndWait(request)
    if (!done || done.ok !== true) throw new Error('Ghost Downloader 下载失败: ' + String(done && done.error ? done.error : '未知错误'))
    return { status: 'saved', path: done.path }
  }

  ipcMain.removeHandler(FILE_SAVE_CHANNEL)
  ipcMain.handle(FILE_SAVE_CHANNEL, wrapper)
  const state = { ipcMain, original }
  globalThis[INSTALL_KEY] = state
  return {
    installed: true,
    dispose() {
      if (globalThis[INSTALL_KEY] !== state) return
      try {
        ipcMain.removeHandler(FILE_SAVE_CHANNEL)
        ipcMain.handle(FILE_SAVE_CHANNEL, original)
      } catch (error) { /* ignore */ }
      delete globalThis[INSTALL_KEY]
    },
  }
}
