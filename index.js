/**
 * dsh-ghd-freedownload — host half.
 *
 * 把 Ghost Downloader（ghd CLI）的任务进度暴露给 DSH Web 客户端：
 *   GET  /ghd-freedownload/tasks                              -> { ok, bin, at, tasks: [...] }
 *   POST /ghd-freedownload/action?op=pause|start|remove&taskId=...[&deleteFiles=1] -> { ok, tasks: [...] }
 *
 * 读取任务，并代界面执行 pause / start / remove；自己不下载任何东西，数据全部来自 ghd 的 stdout JSON。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { TAKEOVER_PROMPT, PROMPT_SECTION, createGhdDownloadTool, createDownloadGuard, installDesktopTakeover } from './takeover.js'
import { autoHealLegacyProfile } from './legacy-profile-migration.js'

/** 打开/定位用的 PowerShell 脚本，和本文件同目录（插件一起分发）。 */
const OPEN_SCRIPT = fileURLToPath(new URL('./open.ps1', import.meta.url))

export const name = 'ghd-freedownload'
export const inject = ['webServer', 'tools', 'systemPrompt']

/**
 * 跨插件下载代理的约定：插件把实现挂到 globalThis[Symbol.for(...)] 上，别的插件
 *（例如 DrawAI）通过它把文件交给 GHD 下载并等待落盘；不再各自直连或调 curl。
 */
export const DOWNLOAD_BROKER_SYMBOL = Symbol.for('dsh.ghd-download-broker.v1')
export const DOWNLOAD_BROKER_VERSION = 1
const BROKER_DEFAULT_TIMEOUT_MS = 30 * 60 * 1000
const BROKER_MAX_TIMEOUT_MS = 4 * 60 * 60 * 1000
const BROKER_DEFAULT_POLL_MS = 500

/** ghd.exe 的候选路径（GD 原地升级或换盘重装时按顺序兜底）。 */
const CANDIDATES = [
  process.env.GHD_BIN,
  process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA + '\\Programs\\Ghost Downloader\\bin\\ghd.exe' : '',
  'C:/Program Files/Ghost Downloader/bin/ghd.exe',
  'C:/Program Files (x86)/Ghost Downloader/bin/ghd.exe',
]

/** GD 的任务库：tasks.jsonl 每行一条任务 JSON，只有那里带 url（ghd task 不返回链接）。 */
const TASKS_LIBRARY = [
  process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA + '\\GhostDownloader\\tasks.jsonl' : '',
  process.env.APPDATA ? process.env.APPDATA + '\\GhostDownloader\\tasks.jsonl' : '',
]
const URL_CACHE_MS = 3000
let urlCache = { at: 0, map: {} }

/** taskId -> { url }；文件不在或全是坏行时给空表，永不抛。 */
async function readUrlMap() {
  const now = Date.now()
  if (now - urlCache.at < URL_CACHE_MS) return urlCache.map
  let text = ''
  for (const file of TASKS_LIBRARY) {
    if (typeof file !== 'string' || file === '' || !existsSync(file)) continue
    try {
      text = await readFile(file, 'utf8')
      break
    } catch (error) {
      text = ''
    }
  }
  const map = {}
  if (text !== '') {
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed === '' || trimmed.charAt(0) !== '{') continue
      try {
        const record = JSON.parse(trimmed)
        const id = record && typeof record.taskId === 'string' ? record.taskId : ''
        if (id === '') continue
        map[id] = { url: typeof record.url === 'string' ? record.url : '' }
      } catch (error) {
        /* 跳过坏行 */
      }
    }
  }
  urlCache = { at: now, map }
  return map
}

let cachedBin
function resolveBin() {
  if (cachedBin !== undefined) {
    // 缓存的绝对路径仍存在就直接用；升级/卸载后路径失效则清掉重新扫描。
    if (cachedBin !== 'ghd' && existsSync(cachedBin)) return cachedBin
    cachedBin = undefined
  }
  for (const candidate of CANDIDATES) {
    if (typeof candidate === 'string' && candidate !== '' && existsSync(candidate)) {
      cachedBin = candidate
      return cachedBin
    }
  }
  // 故意不缓存 'ghd' 兜底：用户刚装好 GD 时下一次调用就会重新扫到默认路径，不用重启 DSH。
  return 'ghd'
}

/**
 * 跑一次 ghd，解析它的 stdout JSON。永不抛异常。
 * 超时 20 秒：前端的请求超时是 25 秒（client.js REQUEST_TIMEOUT_MS），必须比这里长，
 * 这样 ghd 卡住时由 host 返回 {"ok":false,"error":"ghd timed out"}，而不是前端先 abort 拿到浏览器的 AbortError。
 */
/** 子进程环境兜底：测试/服务环境缺少 USERPROFILE 等变量时 ghd 也能定位配置目录。 */
function ghdEnv() {
  const env = { ...process.env }
  const home = env.USERPROFILE || 'C:\\Users\\Administrator'
  if (!env.USERPROFILE) env.USERPROFILE = home
  if (!env.USERNAME) env.USERNAME = 'Administrator'
  if (!env.HOME) env.HOME = home
  if (!env.LOCALAPPDATA) env.LOCALAPPDATA = home + '\\AppData\\Local'
  if (!env.APPDATA) env.APPDATA = home + '\\AppData\\Roaming'
  if (!env.TEMP) env.TEMP = env.LOCALAPPDATA + '\\Temp'
  if (!env.TMP) env.TMP = env.TEMP
  return env
}

function runGhd(args, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(resolveBin(), args, { windowsHide: true, env: ghdEnv() })
    } catch (error) {
      resolve({ ok: false, error: String(error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      try { child.kill() } catch (error) { /* ignore */ }
      finish({ ok: false, error: 'ghd timed out' })
    }, timeoutMs)
    function finish(value) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    if (child.stdout) child.stdout.on('data', (chunk) => { stdout += chunk })
    if (child.stderr) child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => {
      const code = error && error.code ? String(error.code) : ''
      finish({
        ok: false,
        code,
        error: code === 'ENOENT'
          ? 'ghd.exe 不存在：请先安装 Ghost Downloader（https://github.com/XiaoYouChR/Ghost-Downloader-3），或用环境变量 GHD_BIN 指定 ghd.exe 路径'
          : String(error),
      })
    })
    child.on('close', () => {
      const text = stdout.trim()
      if (text === '') {
        finish({ ok: false, error: stderr.trim() || 'ghd produced no output' })
        return
      }
      try {
        const parsed = JSON.parse(text)
        if (parsed !== null && typeof parsed === 'object' && parsed.error !== undefined) {
          const code = parsed.error && parsed.error.code
          const message = parsed.error && parsed.error.message
          finish({ ok: false, code, error: message === undefined ? String(parsed.error) : message })
          return
        }
        finish({ ok: true, result: parsed ? parsed.result : undefined })
      } catch (error) {
        finish({ ok: false, error: stderr.trim() || 'unparsable ghd output: ' + text.slice(0, 200) })
      }
    })
  })
}

/**
 * 打开目录/定位文件/打开文件，实现在同目录 open.ps1：
 *   - 直接 spawn('explorer.exe') 时新窗口会落在 DSH 后面，用户以为「点了没反应」；
 *     open.ps1 走 Start-Process(ShellExecute) 并用 ALT 解锁 SetForegroundWindow，窗口会到前台。
 *   - 定位文件时顺带在资源管理器里选中该文件。
 * 进程 detached + 隐藏控制台：不阻塞宿主，也不闪黑框。
 */
/**
 * 把一组下载链接直接提交给 ghd（不探测、不测速）。
 * request: { urls: string[], folder?: string, name?: string, headers?: string[], conflict?: 'keep'|'overwrite' }
 */
export async function submitDownloadRequest(request) {
  const urls = request && Array.isArray(request.urls) ? request.urls.filter((u) => typeof u === 'string' && u.trim() !== '') : []
  if (urls.length === 0) return { ok: false, error: 'urls 不能为空' }
  const args = ['add']
  if (request && typeof request.folder === 'string' && request.folder.trim() !== '') args.push('-o', request.folder.trim())
  if (request && typeof request.name === 'string' && request.name.trim() !== '') {
    if (urls.length !== 1) return { ok: false, error: 'name 只能在只提交一个 URL 时使用' }
    args.push('--name', request.name.trim())
  }
  if (request && Array.isArray(request.headers)) {
    for (const header of request.headers) {
      if (typeof header !== 'string' || !header.includes(':')) return { ok: false, error: 'headers 每项必须形如 "Name: value"' }
      args.push('-H', header)
    }
  }
  if (request && typeof request.conflict === 'string' && request.conflict !== '') {
    if (request.conflict !== 'keep' && request.conflict !== 'overwrite') return { ok: false, error: 'conflict 只能是 keep 或 overwrite' }
    args.push('--conflict', request.conflict)
  }
  args.push(...urls)
  const run = await runGhd(args, 30000)
  if (run.ok !== true) return { ok: false, error: run.error || 'ghd add 失败' }
  const items = Array.isArray(run.result) ? run.result : []
  const taskIds = items.map((item) => item && typeof item.taskId === 'string' ? item.taskId : '').filter(Boolean)
  if (taskIds.length === 0) return { ok: false, error: 'ghd 未返回任务 ID' }
  return { ok: true, taskIds, items }
}

/** 提交并经 ghd wait 等待完成；Desktop 保存接管用。返回 { ok, path, taskId, name, outputFolder }。 */
export async function downloadViaGhdAndWait(request) {
  const submitted = await submitDownloadRequest(request)
  if (submitted.ok !== true) return submitted
  const taskId = submitted.taskIds[0]
  try { await runGhd(['wait', taskId], 30 * 60 * 1000) } catch (error) { return { ok: false, error: String(error) } }
  const payload = await readTasks(true)
  const task = payload.tasks.find((row) => row.taskId === taskId)
  if (!task) return { ok: false, error: '下载完成后未找到任务 ' + taskId }
  if (task.status !== 'completed') return { ok: false, error: task.error || ('任务未完成：' + task.status), taskId }
  if (!task.outputFolder || !task.name) return { ok: false, error: '任务已完成但缺少输出路径', taskId }
  return { ok: true, taskId, name: task.name, outputFolder: task.outputFolder, path: task.outputFolder.replace(/[\\/]+$/, '') + '\\' + task.name }
}

function brokerError(message, code, extra = {}) {
  const error = new Error(message)
  error.name = 'GhdBrokerError'
  error.code = code
  Object.assign(error, extra)
  return error
}

function brokerAbortError(reason) {
  const cause = reason instanceof Error ? reason : new Error(reason ? String(reason) : '下载已取消')
  const error = new Error(cause.message || '下载已取消')
  error.name = 'AbortError'
  error.code = 'ABORT_ERR'
  error.cause = cause
  return error
}

function brokerDelay(ms) {
  return new Promise((done) => { setTimeout(done, ms) })
}

function emitBrokerProgress(onProgress, event) {
  if (typeof onProgress !== 'function') return
  try { onProgress(Object.freeze(event)) } catch (error) { /* 进度回调失败不影响下载 */ }
}

/** 调用方的 signal 触发后：先暂停；任务还没完成就移除并清掉残包，已完成的不删文件。 */
async function discardOwnedTask(taskId) {
  await runGhd(['pause', taskId])
  let snapshot = null
  try { snapshot = await readTasks(true) } catch (error) { /* 读不到状态时不贸然删文件 */ }
  const task = snapshot && Array.isArray(snapshot.tasks) ? snapshot.tasks.find((row) => row.taskId === taskId) : null
  if (task === null || task === undefined) return
  if (task.status === 'completed') return
  await runGhd(['remove', '--delete-files', taskId])
}

/**
 * 给其他插件用的下载代理：把一个 URL 交给 Ghost Downloader，下载到明确的文件路径，
 * 等它完成并核对文件确实存在。全程只通过 ghd CLI 排队/等待/取消，不自己探测链接。
 *
 * request: {
 *   url: string,
 *   to: string,                  // 完整目标文件路径（绝对路径）；目录与文件名会传给 ghd add
 *   headers?: string[],
 *   signal?: AbortSignal,
 *   timeoutMs?: number,          // 默认 30 分钟，最多 4 小时
 *   pollMs?: number,
 *   onProgress?: (event: { phase, taskId, status, receivedBytes, totalBytes, progress, speed }) => void,
 * }
 * 返回 { ok: true, taskId, path, name, outputFolder, bytes, status }；失败抛带 code 的 Error。
 */
export async function downloadWithGhd(request) {
  if (!request || typeof request !== 'object') throw brokerError('下载请求无效', 'GHD_BAD_REQUEST')
  let url = typeof request.url === 'string' ? request.url.trim() : ''
  if (url === '' && Array.isArray(request.urls)) {
    const urls = request.urls.filter((item) => typeof item === 'string' && item.trim() !== '')
    if (urls.length === 1) url = urls[0].trim()
  }
  if (url === '') throw brokerError('下载请求缺少 url', 'GHD_BAD_REQUEST')
  if (typeof request.to !== 'string' || request.to.trim() === '' || !isAbsolute(request.to.trim())) {
    throw brokerError('下载代理需要绝对的 to 目标文件路径', 'GHD_BAD_REQUEST')
  }
  const to = resolve(request.to.trim())
  const name = basename(to)
  const folder = dirname(to)
  if (name === '' || name === '.' || name === '..') throw brokerError('to 必须是完整的文件路径', 'GHD_BAD_REQUEST')
  const existedBefore = existsSync(to)
  if (request.headers !== undefined && !Array.isArray(request.headers)) {
    throw brokerError('headers 必须是字符串数组', 'GHD_BAD_REQUEST')
  }
  const signal = request.signal
  if (signal && signal.aborted) throw brokerAbortError(signal.reason)

  const configuredTimeout = Number(request.timeoutMs ?? process.env.DSH_GHD_BROKER_TIMEOUT_MS)
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? Math.min(configuredTimeout, BROKER_MAX_TIMEOUT_MS)
    : BROKER_DEFAULT_TIMEOUT_MS
  const configuredPoll = Number(request.pollMs)
  const pollMs = Number.isFinite(configuredPoll) && configuredPoll > 0
    ? Math.min(Math.max(configuredPoll, 10), 5000)
    : BROKER_DEFAULT_POLL_MS

  try { mkdirSync(folder, { recursive: true }) } catch (error) {
    throw brokerError('无法创建下载目录：' + (error && error.message ? error.message : error), 'GHD_BAD_DESTINATION', { cause: error })
  }
  const submitted = await submitDownloadRequest({
    urls: [url],
    folder,
    name,
    ...(request.headers !== undefined ? { headers: request.headers } : {}),
    conflict: 'overwrite',
  })
  if (submitted.ok !== true) throw brokerError('无法交给 Ghost Downloader：' + (submitted.error || '提交失败'), 'GHD_SUBMIT_FAILED')
  const taskId = submitted.taskIds[0]

  let aborted = false
  let wakeAbort
  const abortWake = new Promise((done) => { wakeAbort = done })
  const onAbort = () => {
    aborted = true
    if (typeof wakeAbort === 'function') wakeAbort()
  }
  if (signal) signal.addEventListener('abort', onAbort, { once: true })
  if (signal && signal.aborted) onAbort()

  const deadline = Date.now() + timeoutMs
  let lastStatus = ''
  let lastReceived = -1
  let lastTotal = -1
  let consecutiveReadFailures = 0
  try {
    while (true) {
      if (aborted || (signal && signal.aborted)) {
        await discardOwnedTask(taskId)
        throw brokerAbortError(signal ? signal.reason : undefined)
      }
      if (Date.now() >= deadline) {
        await discardOwnedTask(taskId)
        throw brokerError('Ghost Downloader 下载超时（' + Math.round(timeoutMs / 1000) + ' 秒）', 'GHD_DOWNLOAD_TIMEOUT', { taskId })
      }

      const payload = await readTasks(true)
      if (!payload || payload.ok !== true) {
        consecutiveReadFailures += 1
        if (consecutiveReadFailures >= 5) {
          await discardOwnedTask(taskId)
          throw brokerError('读取 Ghost Downloader 任务失败：' + ((payload && payload.error) || 'ghd tasks 失败'), 'GHD_TASKS_UNAVAILABLE', { taskId })
        }
      } else {
        consecutiveReadFailures = 0
        const task = payload.tasks.find((row) => row.taskId === taskId)
        if (!task) {
          throw brokerError('Ghost Downloader 里已找不到任务 ' + taskId + '（可能被取消或清除）', 'GHD_TASK_MISSING', { taskId })
        }
        const totalBytes = Number(task.fileSize) > 0 ? Number(task.fileSize) : 0
        let receivedBytes = Number(task.receivedBytes) > 0 ? Number(task.receivedBytes) : 0
        if (receivedBytes === 0 && totalBytes > 0 && Number(task.progress) > 0) {
          receivedBytes = Math.min(totalBytes, Math.round(totalBytes * Number(task.progress) / 100))
        }
        const progress = Number(task.progress) > 0
          ? Math.min(100, Number(task.progress))
          : (totalBytes > 0 ? Math.round(receivedBytes / totalBytes * 1000) / 10 : 0)
        if (task.status === 'completed') {
  if (!existsSync(to)) {
            throw brokerError('Ghost Downloader 报告完成，但目标文件不存在：' + to, 'GHD_OUTPUT_MISSING', { taskId })
          }
          const bytes = statSync(to).size
          emitBrokerProgress(request.onProgress, Object.freeze({
            phase: 'completed', taskId, status: task.status,
            receivedBytes: bytes, totalBytes: bytes || totalBytes, progress: 100, speed: 0,
          }))
          return {
            ok: true, taskId, status: task.status, path: to, name, outputFolder: folder, bytes,
          }
        }
        if (['failed', 'error', 'cancelled', 'canceled'].includes(task.status)) {
          await discardOwnedTask(taskId)
          throw brokerError('Ghost Downloader 下载失败：' + (task.error || ('任务状态 ' + task.status)), 'GHD_DOWNLOAD_FAILED', { taskId, status: task.status })
        }
        if (task.status !== lastStatus || receivedBytes !== lastReceived || totalBytes !== lastTotal) {
          lastStatus = task.status
          lastReceived = receivedBytes
          lastTotal = totalBytes
          emitBrokerProgress(request.onProgress, Object.freeze({
            phase: task.status, taskId, status: task.status,
            receivedBytes, totalBytes, progress, speed: Number(task.speed) > 0 ? Number(task.speed) : 0,
          }))
        }
      }
      if (aborted) continue
      const left = deadline - Date.now()
      if (left <= 0) continue
      await Promise.race([abortWake, brokerDelay(Math.min(pollMs, left))])
    }
  } catch (error) {
    // 失败的下载不能留下半个目标文件：否则下一次会把它当成已下载的安全缓存。
    if (!existedBefore) {
      try { rmSync(to, { force: true }) } catch (error) { /* 清理失败不掩盖原始错误 */ }
    }
    throw error
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}

/** 挂上跨插件下载代理；返回卸载函数（只撤自己装的那一份，不误删新实例的）。 */
function installDownloadBroker() {
  const previous = globalThis[DOWNLOAD_BROKER_SYMBOL]
  const broker = Object.freeze({
    version: DOWNLOAD_BROKER_VERSION,
    provider: name,
    download: downloadWithGhd,
  })
  globalThis[DOWNLOAD_BROKER_SYMBOL] = broker
  return () => {
    if (globalThis[DOWNLOAD_BROKER_SYMBOL] === broker) {
      if (previous === undefined) delete globalThis[DOWNLOAD_BROKER_SYMBOL]
      else globalThis[DOWNLOAD_BROKER_SYMBOL] = previous
    }
  }
}

function runOpenScript(what, target) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-File',
          OPEN_SCRIPT,
          '-Mode',
          what,
          '-Path',
          target,
        ],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      )
    } catch (error) {
      resolve({ ok: false, error: String(error) })
      return
    }
    let out = ''
    let err = ''
    let settled = false
    const finish = (value) => {
      if (settled === true) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch (error) {}
      finish({ ok: false, error: '打开脚本超时（15s）' })
    }, 15000)
    if (child.stdout) child.stdout.on('data', (chunk) => { out += chunk })
    if (child.stderr) child.stderr.on('data', (chunk) => { err += chunk })
    child.on('error', (error) => finish({ ok: false, error: String(error) }))
    child.on('close', (code) => {
      const text = out.trim()
      if (/^ok\b/.test(text)) {
        finish({ ok: true })
        return
      }
      const detail = text !== '' ? text : (err.trim() !== '' ? err.trim() : 'exit ' + code)
      finish({ ok: false, error: detail.slice(0, 400) })
    })
  })
}

/** explorer.exe 兜底：脚本不可用时至少把窗口开出来（可能不抢前台）。 */
function openWithExplorer(what, target) {
  try {
    const args = what === 'folder' ? [target] : ['/select,' + target]
    const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore' })
    if (child && typeof child.on === 'function') child.on('error', () => {})
    if (child && typeof child.unref === 'function') child.unref()
    return true
  } catch (error) {
    return false
  }
}

async function openPath(what, target) {
  if (existsSync(OPEN_SCRIPT)) {
    const result = await runOpenScript(what, target)
    if (result.ok === true) return { ok: true, via: 'powershell' }
    if (openWithExplorer(what, target) === true) {
      return { ok: true, via: 'explorer', note: result.error }
    }
    return { ok: false, error: result.error }
  }
  if (openWithExplorer(what, target) === true) return { ok: true, via: 'explorer' }
  return { ok: false, error: 'open.ps1 不存在，explorer 也启动失败' }
}

const GHD_BROWSER_CONFIG = [
  process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA + '\\GhostDownloader\\UserConfig.json' : '',
  process.env.APPDATA ? process.env.APPDATA + '\\GhostDownloader\\UserConfig.json' : '',
].filter(Boolean)
const BROWSER_TASK_PROTOCOL_VERSION = 2
const BROWSER_EXTENSION_PORTS = [14370, 24370, 34370, 44370, 38370]

function finiteNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/**
 * `ghd tasks` / `ghd task` 的 JSON 摘要在 fileSize 未知时只有 progress:0、fileSize:0，
 * 连 speed / receivedBytes 都不带。GHD 的浏览器扩展 WebSocket（默认 14370）的
 * task_snapshot 才带 toTaskSummary() 里的实时 receivedBytes 和 speed。
 * 这个探针只读快照，失败时安静返回 null，绝不阻塞 /tasks。
 */
function readBrowserSnapshotOverWebSocket(port, token, timeoutMs) {
  return new Promise((resolve) => {
    if (typeof globalThis.WebSocket !== 'function') return resolve(null)
    let ws
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { if (ws) ws.close() } catch (error) { /* ignore */ }
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    try {
      ws = new globalThis.WebSocket('ws://127.0.0.1:' + port)
    } catch (error) {
      return finish(null)
    }
    ws.addEventListener('open', () => {
      try {
        ws.send(JSON.stringify({
          type: 'hello',
          protocolVersion: BROWSER_TASK_PROTOCOL_VERSION,
          token,
          extensionVersion: 'dsh-ghd-freedownload',
          installType: 'dsh-plugin',
        }))
      } catch (error) { finish(null) }
    })
    ws.addEventListener('message', (event) => {
      let data
      try { data = JSON.parse(String(event.data)) } catch (error) { return }
      if (data && data.type === 'hello_ack') {
        try { ws.send(JSON.stringify({ type: 'subscribe_tasks' })) } catch (error) { finish(null) }
      } else if (data && data.type === 'task_snapshot') {
        finish(Array.isArray(data.tasks) ? data.tasks : [])
      }
    })
    ws.addEventListener('error', () => finish(null))
    ws.addEventListener('close', () => finish(null))
  })
}

async function readBrowserTaskSnapshot() {
  if (typeof globalThis.WebSocket !== 'function') return []
  let config = null
  for (const file of GHD_BROWSER_CONFIG) {
    try {
      config = JSON.parse(await readFile(file, 'utf8'))
      break
    } catch (error) { /* try next path */ }
  }
  const browser = config && config.Browser ? config.Browser : null
  const token = browser && typeof browser.BrowserExtensionPairToken === 'string' ? browser.BrowserExtensionPairToken : ''
  if (token === '') return []
  const configuredPort = browser ? Number(browser.Port) : 0
  const ports = [...new Set([configuredPort, ...BROWSER_EXTENSION_PORTS].filter((port) => Number.isInteger(port) && port > 0))]
  for (const port of ports) {
    const tasks = await readBrowserSnapshotOverWebSocket(port, token, 800)
    if (tasks !== null) return tasks
  }
  return []
}

function shapeTask(task, urls, live) {
  const taskId = task && task.taskId ? task.taskId : ''
  const known = urls && taskId !== '' ? urls[taskId] : null
  const liveBytes = live ? finiteNonNegative(live.receivedBytes) : 0
  const liveSpeed = live ? finiteNonNegative(live.speed) : 0
  const liveProgress = live ? finiteNonNegative(live.progress) : 0
  const liveFileSize = live ? finiteNonNegative(live.fileSize) : 0
  const shaped = {
    taskId,
    name: task && task.name ? task.name : '',
    status: task && task.status ? task.status : 'unknown',
    progress: Math.max(task && typeof task.progress === 'number' ? task.progress : 0, liveProgress),
    fileSize: Math.max(task && typeof task.fileSize === 'number' ? task.fileSize : 0, liveFileSize),
    outputFolder: task && task.outputFolder ? task.outputFolder : '',
    url: known && typeof known.url === 'string' ? known.url : '',
    error: task && task.error ? task.error : null,
  }
  if (live) {
    shaped.receivedBytes = liveBytes
    shaped.speed = liveSpeed
  }
  return shaped
}

/** 1.2 秒缓存：多标签 / 1.5 秒轮询不会把 ghd 进程堆起来。 */
const CACHE_MS = 1200
let cache = { at: 0, payload: null }
/** 读取序号：每发起一次读取就 +1，用来判断谁的结果更新（比 Date.now() 更可靠——同一毫秒内发起的两次读取时间戳会相等，旧结果就可能覆盖新结果）。 */
let readSeq = 0
/** 当前缓存里 payload 对应的读取序号。 */
let cacheSeq = 0
/** 进行中的非强制读取：并发的轮询/多标签共用同一次 ghd 调用。ghd 变慢时不会再越堆越多进程把它拖得更慢。 */
let inflight = null

function readTasks(force) {
  const started = Date.now()
  const seq = ++readSeq
  if (force !== true && cache.payload !== null && started - cache.at < CACHE_MS) return Promise.resolve(cache.payload)
  if (force !== true && inflight !== null) return inflight
  // 强制刷新（动作后的重读）开始后，更早的普通轮询结果已经过期：后续普通读取不再复用它。
  if (force === true) inflight = null
  let task
  task = (async () => {
    try {
      const run = await runGhd(['tasks'])
      const list = run.ok === true && Array.isArray(run.result) ? run.result : []
      const urls = await readUrlMap()
      const liveTasks = list.some((item) => item && (item.status === 'running' || item.status === 'paused' || item.status === 'waiting'))
        ? await readBrowserTaskSnapshot()
        : []
      const liveById = new Map()
      for (const item of liveTasks) {
        if (item && typeof item.taskId === 'string' && item.taskId !== '') liveById.set(item.taskId, item)
      }
      const payload = {
        ok: run.ok === true,
        at: started,
        bin: resolveBin(),
        error: run.ok === true ? null : run.error,
        tasks: list.map((task) => shapeTask(task, urls, liveById.get(task && task.taskId) || null)),
      }
      // 强制读取（操作后的刷新）可能比更早发起的普通轮询晚返回/早返回：只让更新的那次写缓存，旧结果不覆盖新结果。
      if (seq > cacheSeq) {
        cacheSeq = seq
        cache = { at: started, payload }
      }
      return payload
    } finally {
      if (inflight === task) inflight = null
    }
  })()
  // 只有普通轮询走 inflight；force（动作后的强制刷新）必须重新读，否则会拿到动作前的旧任务列表。
  if (force !== true) inflight = task
  return task
}

function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/** 同源校验：只防跨站改写，Origin 缺失（桌面外壳）放行。 */
function isSameOrigin(req) {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return true
  const host = req.headers.host
  if (typeof host !== 'string' || host === '') return false
  try {
    return new URL(origin).host === host
  } catch (error) {
    return false
  }
}

async function handle(req, res) {
  let url
  try {
    url = new URL(req.url === undefined ? '/' : req.url, 'http://localhost')
  } catch (error) {
    sendJson(res, 400, { ok: false, error: 'bad url' })
    return
  }
  const path = url.pathname

  if (path === '/ghd-freedownload/tasks') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' })
      return
    }
    sendJson(res, 200, await readTasks(false))
    return
  }

  if (path === '/ghd-freedownload/action') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' })
      return
    }
    if (!isSameOrigin(req)) {
      sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
      return
    }
    const op = url.searchParams.get('op')
    const taskId = url.searchParams.get('taskId')
    if (taskId === null || taskId === '' || (op !== 'pause' && op !== 'start' && op !== 'remove')) {
      sendJson(res, 400, { ok: false, error: 'op must be pause|start|remove and taskId is required' })
      return
    }
    const deleteFiles = url.searchParams.get('deleteFiles') === '1'
    const args = op === 'remove'
      ? (deleteFiles ? ['remove', '--delete-files', taskId] : ['remove', taskId])
      : [op, taskId]
    const run = await runGhd(args)
    const payload = await readTasks(true)
    // ghd 已经把任务丢掉时（常见于 GD 重启或清空历史），remove 会报
    // "No task with ID ..."。这不是失败，而是目标状态已达成，按成功处理并让前端把行移除。
    // 只对 remove 这样放行：pause / start 遇到同一条报错仍是真失败，不能吞掉。
    const gone = op === 'remove' && run.ok !== true && /No task with ID/i.test(String(run.error || ''))
    const ok = run.ok === true || gone
    sendJson(res, ok ? 200 : 500, {
      ok,
      error: ok ? null : run.error,
      note: gone ? 'ghd 里已没有这条任务，已从列表移除' : null,
      tasks: payload.tasks,
    })
    return
  }

  if (path === '/ghd-freedownload/open') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' })
      return
    }
    if (!isSameOrigin(req)) {
      sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
      return
    }
    const what = url.searchParams.get('what') || 'folder'
    if (what !== 'file' && what !== 'folder' && what !== 'reveal') {
      sendJson(res, 400, { ok: false, error: 'what must be file|folder|reveal' })
      return
    }
    const taskId = url.searchParams.get('taskId') || ''
    // 客户端会把 outputFolder / name 一起传上来：ghd 任务列表读不到时也能打开已下载的东西。
    let folder = url.searchParams.get('folder') || ''
    let name = url.searchParams.get('name') || ''
    if (folder === '' && taskId !== '') {
      const payload = await readTasks(true)
      const task = payload.tasks.find((row) => row.taskId === taskId)
      if (task === undefined) {
        sendJson(res, 404, { ok: false, error: 'ghd 里已经没有这个任务了（可能已被移除），无法定位文件' })
        return
      }
      folder = task.outputFolder
      name = task.name
    }
    if (folder === '') {
      sendJson(res, 400, { ok: false, error: '缺少目录：需要 taskId 或 folder' })
      return
    }
    if (existsSync(folder) !== true) {
      sendJson(res, 404, { ok: false, error: '目录不存在：' + folder })
      return
    }
    const target = name === '' ? folder : folder.replace(/[\\/]+$/, '') + '\\' + name
    if (what !== 'folder' && existsSync(target) !== true) {
      sendJson(res, 404, { ok: false, error: '文件不存在：' + target })
      return
    }
    const opened = await openPath(what, what === 'folder' ? folder : target)
    if (opened.ok !== true) {
      sendJson(res, 500, { ok: false, error: opened.error || '打开失败' })
      return
    }
    sendJson(res, 200, {
      ok: true,
      what,
      target: what === 'folder' ? folder : target,
      via: opened.via,
      note: opened.note,
    })
    return
  }

  sendJson(res, 404, { ok: false, error: 'not found' })
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
/** 安装强制接管：system prompt + ghd_download 工具 + shell/web_fetch guard + Desktop file-save 包装。 */
function installTakeover(scope) {
  const disposers = []
  const add = (value) => {
    if (typeof value === 'function') disposers.push(value)
    else if (value && typeof value.dispose === 'function') disposers.push(() => value.dispose())
  }
  if (scope.systemPrompt && typeof scope.systemPrompt.section === 'function') {
    add(scope.systemPrompt.section({ name: PROMPT_SECTION, order: 480, text: TAKEOVER_PROMPT }))
  }
  if (scope.tools && typeof scope.tools.register === 'function') {
    add(scope.tools.register(createGhdDownloadTool({ submit: submitDownloadRequest })))
  }
  if (scope.tools && typeof scope.tools.guard === 'function') {
    add(scope.tools.guard(createDownloadGuard()))
  }
  try {
    const require = createRequire(import.meta.url)
    const electron = require('electron')
    const installed = installDesktopTakeover(electron, downloadViaGhdAndWait)
    if (installed && installed.installed === true) add(installed.dispose)
  } catch (error) { /* 非 Electron 环境（CLI/测试）：跳过 Desktop 接管 */ }
  return () => {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch (error) { /* ignore */ }
    }
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  // v1.6.4: if this copy was loaded from a legacy manual insert, remove that
  // insert from the profile after backing it up. Otherwise the duplicated row
  // makes the plugin manager refuse uninstall/update with "bundle-in-use".
  autoHealLegacyProfile()

  // 跨插件下载代理：DrawAI 等插件通过它把安装素材包/FFmpeg 的下载交给 GHD。
  // 挂在宿主全局而不是 ctx 服务上，测试或子插件无需知道本插件的模块路径。
  if (ctx && typeof ctx.effect === 'function') {
    ctx.effect(() => installDownloadBroker(), 'ghd-freedownload: download broker')
  }

  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: '/ghd-freedownload',
      handler: handle,
    })
    return () => {
      if (typeof dispose === 'function') dispose()
      cache = { at: 0, payload: null }
      cacheSeq = 0
      inflight = null
    }
  }, 'ghd-freedownload: routes')

  const registerTakeover = (scope) => {
    scope.effect(() => installTakeover(scope), 'ghd-freedownload: takeover')
  }
  try {
    if (typeof ctx.inject === 'function') {
      ctx.inject(['tools', 'systemPrompt'], registerTakeover)
    } else if (ctx.tools && ctx.systemPrompt && typeof ctx.effect === 'function') {
      registerTakeover(ctx)
    }
  } catch (error) { /* 没有 tools/systemPrompt 服务时不阻塞进度药丸 */ }
}
