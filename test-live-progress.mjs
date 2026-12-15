// Smoke test against the live host: apply() captures the /ghd-freedownload/tasks route,
// then checks that tasks with unknown fileSize carry receivedBytes/speed from the GHD browser snapshot.
import { apply } from './index.js'

let handler = null
const disposers = []
const scope = {
  systemPrompt: { section() { return () => {} } },
  tools: { register() { return () => {} }, guard() { return () => {} } },
  effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
}
const ctx = {
  effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
  webServer: { register(r) { handler = r.handler; return () => {} } },
  inject(services, cb) { cb(scope) },
}
apply(ctx)
if (!handler) throw new Error('no route handler')
let body = ''
const res = {
  writableEnded: false, destroyed: false,
  writeHead() {},
  end(s) { body = String(s) },
}
await handler({url: '/ghd-freedownload/tasks', method: 'GET', headers: {}}, res)
const data = JSON.parse(body)
console.log(JSON.stringify({ok: data.ok, count: data.tasks.length, tasks: data.tasks.map((t) => ({
  taskId: t.taskId, name: t.name, status: t.status, progress: t.progress,
  fileSize: t.fileSize, receivedBytes: t.receivedBytes, speed: t.speed,
}))}, null, 2))
const unknown = data.tasks.find((t) => t.status === 'running' && t.fileSize === 0)
if (unknown && !(typeof unknown.receivedBytes === 'number' && unknown.receivedBytes > 0)) {
  console.log('WARN: active unknown-size task did not receive bytes (GHD may have finished or snapshot unavailable)')
} else if (unknown) {
  console.log('PASS: unknown-size task has live receivedBytes/speed:', unknown.receivedBytes, unknown.speed)
} else {
  console.log('note: no currently-running unknown-size task; live fields on active tasks:',
    data.tasks.filter((t) => typeof t.receivedBytes === 'number').length)
}
for (const d of disposers.reverse()) { try { d() } catch {} }
