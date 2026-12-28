import assert from 'node:assert/strict'
import { apply } from './index.js'

const routes = []
const sections = []
const tools = []
const guards = []
const disposers = []
let injected = null
const scope = {
  systemPrompt: { section(s) { sections.push(s); return () => {} } },
  tools: { register(t) { tools.push(t); return () => {} }, guard(g) { guards.push(g); return () => {} } },
  effect(fn) { const d = fn(); disposers.push(d); return d },
}
const ctx = {
  effect(fn) { const d = fn(); disposers.push(d); return d },
  webServer: { register(r) { routes.push(r); return () => {} } },
  inject(services, cb) { injected = services.slice(); cb(scope) },
}
apply(ctx)
assert.deepEqual(injected, ['tools', 'systemPrompt'])
assert.equal(routes.length, 1)
assert.equal(routes[0].path, '/ghd-freedownload')
assert.equal(sections.length, 1)
assert.equal(sections[0].name, 'ghd-freedownload:takeover')
assert.match(sections[0].text, /ghd_download/)
assert.equal(tools.length, 1)
assert.equal(tools[0].name, 'ghd_download')
assert.equal(tools[0].parameters.required[0], 'urls')
assert.equal(guards.length, 1)
const denied = guards[0]({ name: 'bash', arguments: { command: 'curl -I https://example.com/a.zip' } })
assert.equal(typeof denied.reason, 'string')
assert.match(denied.reason, /^已拦截：/)
assert.equal(denied.info.name, 'dsh-ghd-freedownload Guard')
assert.equal(denied.info.code, 'GHD_TAKEOVER_REQUIRED')
assert.equal(typeof denied.info.reason, 'string')
assert.equal(guards[0]({ name: 'bash', arguments: { command: 'ghd tasks' } }), undefined)
const bad = await tools[0].execute({ urls: ['ftp://bad'] })
assert.equal(bad.ok, false)
console.log('ok - apply registers prompt, tool, guard, routes')
for (const d of disposers.reverse()) { try { if (typeof d === 'function') d() } catch (e) {} }
console.log('RESULT 1/1')
