import assert from 'node:assert/strict'
import { createGhdDownloadTool, createDownloadGuard, installDesktopTakeover, TAKEOVER_PROMPT, isDirectDownloadUrl } from './takeover.js'

let passed = 0
const tests = []
function test(name, fn) { tests.push([name, fn]) }

test('prompt contains hard takeover rules', () => {
  assert.match(TAKEOVER_PROMPT, /ghd_download/)
  assert.match(TAKEOVER_PROMPT, /禁止任何测试/)
  assert.match(TAKEOVER_PROMPT, /ghd probe/)
  assert.match(TAKEOVER_PROMPT, /curl/)
  assert.match(TAKEOVER_PROMPT, /直接删除下载的原始文件/)
  assert.match(TAKEOVER_PROMPT, /临时解压目录/)
  assert.match(TAKEOVER_PROMPT, /界面清理不会删除磁盘文件|界面的「清理」不删除磁盘文件/)
})

test('tool validates arguments and submits raw urls', async () => {
  const calls = []
  const tool = createGhdDownloadTool({ submit: async (req) => { calls.push(req); return { ok: true, taskIds: ['tsk_1'] } } })
  assert.equal(tool.name, 'ghd_download')
  for (const args of [
    {}, { urls: [] }, { urls: ['ftp://x/a'] }, { urls: ['https://u:p@x/a'] },
    { urls: ['https://x/a', 'https://x/b'], name: 'n' }, { urls: ['https://x/a'], headers: ['bad'] },
    { urls: ['https://x/a'], conflict: 'nope' }, { urls: [5] }, { urls: [''] },
  ]) {
    const r = await tool.execute(args)
    assert.equal(r.ok, false, JSON.stringify(args))
  }
  assert.equal(calls.length, 0)
  const r = await tool.execute({ urls: ['https://cdn.example.com/a.zip', 'magnet:?xt=urn:btih:abc'], folder: 'D:\\dl', headers: ['Referer: https://example.com'], conflict: 'overwrite' })
  assert.deepEqual(r, { ok: true, taskIds: ['tsk_1'] })
  assert.deepEqual(calls[0], { urls: ['https://cdn.example.com/a.zip', 'magnet:?xt=urn:btih:abc'], folder: 'D:\\dl', headers: ['Referer: https://example.com'], conflict: 'overwrite' })
  const single = await tool.execute({ urls: ['https://cdn.example.com/a.zip'], name: 'a.zip', conflict: 'keep' })
  assert.equal(single.ok, true)
  assert.equal(calls[1].name, 'a.zip')
  assert.equal(calls[1].conflict, 'keep')
})

test('tool output render is friendly', () => {
  const tool = createGhdDownloadTool({ submit: async () => ({ ok: true, taskIds: [] }) })
  const ok = tool.output.render({}, { ok: true, taskIds: ['tsk_1', 'tsk_2'] })
  assert.match(ok[0].text, /tsk_1, tsk_2/)
  assert.match(ok[0].text, /未进行任何探测/)
  assert.match(ok[0].text, /直接删除下载文件/)
  const bad = tool.output.render({}, { ok: false, error: 'boom' })
  assert.match(bad[0].text, /boom/)
})

test('direct download url detection', () => {
  assert.equal(isDirectDownloadUrl('https://example.com/setup.exe'), true)
  assert.equal(isDirectDownloadUrl('https://github.com/a/b/releases/download/v1/app.zip'), true)
  assert.equal(isDirectDownloadUrl('https://huggingface.co/org/model/resolve/main/model.gguf'), true)
  assert.equal(isDirectDownloadUrl('https://example.com/dataset.parquet?download=1'), true)
  assert.equal(isDirectDownloadUrl('https://example.com/page'), false)
  assert.equal(isDirectDownloadUrl('http://localhost/a.zip'), false)
})

test('guard blocks probing and allows ordinary work', () => {
  const guard = createDownloadGuard()
  const blocked = [
    { name: 'bash', arguments: { command: 'curl -I https://example.com/a.zip' } },
    { name: 'bash', arguments: { command: 'wget --spider https://example.com/a.zip' } },
    { name: 'pwsh', arguments: { command: 'Invoke-WebRequest -Uri https://example.com/a.zip -Method Head' } },
    { name: 'pwsh', arguments: { command: 'iwr https://example.com/a.zip -Method Head' } },
    { name: 'bash', arguments: { command: "python -c \"import requests; requests.head('https://example.com/a')\"" } },
    { name: 'run_code', arguments: { code: "const r = await fetch('https://example.com/a.bin')" } },
    { name: 'bash', arguments: { command: 'ghd probe https://example.com/a.zip' } },
    { name: 'bash', arguments: { command: 'ghd add https://example.com/a.zip' } },
    { name: 'pwsh', arguments: { command: 'Test-NetConnection example.com -Port 443' } },
    { name: 'bash', arguments: { command: 'certutil -urlcache -f https://example.com/a.exe a.exe' } },
    { name: 'web_fetch', arguments: { url: 'https://example.com/setup.exe' } },
    { name: 'web_fetch', arguments: { url: 'https://github.com/a/b/releases/download/v1/app.zip' } },
    { name: 'web_fetch', arguments: { url: 'https://huggingface.co/org/model/resolve/main/model.gguf' } },
    { name: 'bash', arguments: { command: 'uv python install 3.13' } },
    { name: 'pwsh', arguments: { command: 'uv venv --python 3.13 D:\\tools\\depth-anything-3\\.venv' } },
    { name: 'bash', arguments: { command: 'uv tool install ruff' } },
    { name: 'bash', arguments: { command: 'uvx ruff check .' } },
    { name: 'bash', arguments: { command: 'uv run --python 3.13 python -V' } },
  ]
  for (const exec of blocked) assert.equal(typeof guard(exec), 'string', JSON.stringify(exec))
  const allowed = [
    { name: 'bash', arguments: { command: 'git clone https://github.com/foo/bar.git' } },
    { name: 'bash', arguments: { command: 'ghd tasks' } },
    { name: 'bash', arguments: { command: 'npm install left-pad' } },
    { name: 'bash', arguments: { command: 'uv pip install numpy' } },
    { name: 'bash', arguments: { command: 'uv venv --python D:\\tools\\python\\cpython-3.13.18-windows-x86_64-none\\python.exe .venv' } },
    { name: 'bash', arguments: { command: 'uv --version' } },
    { name: 'web_fetch', arguments: { url: 'https://example.com/article' } },
    { name: 'web_search', arguments: { query: 'https://example.com/a.zip' } },
    { name: 'bash', arguments: { command: "rm -f 'D:/下载/setup.exe'" } },
    { name: 'pwsh', arguments: { command: "Remove-Item -LiteralPath 'D:\\下载\\setup.exe' -Force" } },
    { name: 'run_code', arguments: { code: "const r = await fetch('http://localhost:3000/api')" } },
    { name: 'read_file', arguments: { path: 'x' } },
  ]
  for (const exec of allowed) assert.equal(guard(exec), undefined, JSON.stringify(exec))
})

test('desktop wrapper takes over only remote http(s) file saves', async () => {
  const handlers = new Map()
  const ipcMain = { _invokeHandlers: handlers, handle(ch, fn) { handlers.set(ch, fn) }, removeHandler(ch) { handlers.delete(ch) } }
  let originalCalls = 0
  const original = async (event, value) => { originalCalls++; return { status: 'requested', value } }
  handlers.set('dsh-desktop:file-save', original)
  const electron = {
    ipcMain,
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: 'D:\\dl\\chosen.bin' }) },
    BrowserWindow: { fromWebContents: () => ({}) },
  }
  const submitted = []
  const res = installDesktopTakeover(electron, async (req) => { submitted.push(req); return { ok: true, path: 'D:\\dl\\' + (req.name || 'file.bin') } })
  assert.equal(res.installed, true)
  assert.equal(installDesktopTakeover(electron, async () => ({ ok: true })).installed, false)
  const wrapper = handlers.get('dsh-desktop:file-save')
  const saved = await wrapper({ sender: {} }, { url: 'https://cdn.example.com/file.bin', name: 'file.bin' })
  assert.equal(saved.status, 'saved')
  assert.equal(submitted[0].url, 'https://cdn.example.com/file.bin')
  assert.equal(submitted[0].name, 'file.bin')
  const fallback = await wrapper({}, { url: 'blob:http://localhost/abc' })
  assert.equal(fallback.status, 'requested')
  assert.equal(originalCalls, 1)
  const local = await wrapper({}, { url: 'http://127.0.0.1:3000/a.bin' })
  assert.equal(local.status, 'requested')
  assert.equal(originalCalls, 2)
  const saveAs = await wrapper({ sender: {} }, { url: 'https://cdn.example.com/file.bin', mode: 'saveAs', name: 'orig.bin' })
  assert.equal(saveAs.status, 'saved')
  assert.equal(submitted[1].folder, 'D:\\dl')
  assert.equal(submitted[1].name, 'chosen.bin')
  res.dispose()
  assert.equal(handlers.get('dsh-desktop:file-save'), original)
})

for (const [name, fn] of tests) {
  try { await fn(); passed++; console.log('ok', passed, '-', name) }
  catch (error) { console.error('FAIL', name, error); process.exitCode = 1; break }
}
console.log('RESULT', passed + '/' + tests.length)
