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
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

/** 打开/定位用的 PowerShell 脚本，和本文件同目录（插件一起分发）。 */
const OPEN_SCRIPT = fileURLToPath(new URL('./open.ps1', import.meta.url))

export const name = 'ghd-freedownload'
export const inject = ['webServer']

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
  if (cachedBin !== undefined && (cachedBin === 'ghd' || existsSync(cachedBin))) return cachedBin
  for (const candidate of CANDIDATES) {
    if (typeof candidate === 'string' && candidate !== '' && existsSync(candidate)) {
      cachedBin = candidate
      return cachedBin
    }
  }
  cachedBin = 'ghd'
  return 'ghd'
}

/** 跑一次 ghd，解析它的 stdout JSON。永不抛异常。 */
function runGhd(args, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(resolveBin(), args, { windowsHide: true })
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

function shapeTask(task, urls) {
  const taskId = task && task.taskId ? task.taskId : ''
  const known = urls && taskId !== '' ? urls[taskId] : null
  return {
    taskId,
    name: task && task.name ? task.name : '',
    status: task && task.status ? task.status : 'unknown',
    progress: task && typeof task.progress === 'number' ? task.progress : 0,
    fileSize: task && typeof task.fileSize === 'number' ? task.fileSize : 0,
    outputFolder: task && task.outputFolder ? task.outputFolder : '',
    url: known && typeof known.url === 'string' ? known.url : '',
    error: task && task.error ? task.error : null,
  }
}

/** 1.2 秒缓存：多标签/2 秒轮询不会把 ghd 进程堆起来。 */
const CACHE_MS = 1200
let cache = { at: 0, payload: null }

async function readTasks(force) {
  const now = Date.now()
  if (force !== true && cache.payload !== null && now - cache.at < CACHE_MS) return cache.payload
  const run = await runGhd(['tasks'])
  const list = run.ok === true && Array.isArray(run.result) ? run.result : []
  const urls = await readUrlMap()
  const payload = {
    ok: run.ok === true,
    at: now,
    bin: resolveBin(),
    error: run.ok === true ? null : run.error,
    tasks: list.map((task) => shapeTask(task, urls)),
  }
  cache = { at: now, payload }
  return payload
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
    const gone = run.ok !== true && /No task with ID/i.test(String(run.error || ''))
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
export function apply(ctx) {
  ctx.effect(() => {
    const dispose = ctx.webServer.register({
      kind: 'prefix',
      path: '/ghd-freedownload',
      handler: handle,
    })
    return () => {
      if (typeof dispose === 'function') dispose()
      cache = { at: 0, payload: null }
    }
  }, 'ghd-freedownload: routes')
}
