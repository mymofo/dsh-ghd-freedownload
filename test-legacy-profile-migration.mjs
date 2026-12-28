import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseDocument } from 'yaml'
import { healLegacyProfilePatch, removeLegacyInserts } from './legacy-profile-migration.js'

let n = 0
function ok(name) { n += 1; console.log('ok - ' + name) }
function tempProfile({ bundles = ['dsh-ghd-freedownload'], dep = true } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ghd-legacy-'))
  const pkg = {
    name: 'test-profile',
    dependencies: {},
    dsh: { profile: { bundles } },
  }
  if (dep) pkg.dependencies['dsh-ghd-freedownload'] = '1.6.3'
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  writeFileSync(path.join(dir, 'cordis.patch.yml'), [
    '# kept comment',
    '- id: alpha',
    '  name: alpha',
    '  config:',
    '    enabled: true',
    '- insert:',
    '    - id: ghd-freedownload',
    '      name: dsh-ghd-freedownload',
    '      config: {}',
    '- insert:',
    '    - id: neighbour',
    '      name: neighbour-plugin',
    '      config: {}',
    '- id: beta',
    '  name: beta',
    '',
  ].join('\n'))
  return dir
}

// 1. pure cleanup keeps the rest of the document and comments
{
  const yaml = await import('yaml')
  const before = parseDocument('- insert:\n    - id: ghd-freedownload\n      name: dsh-ghd-freedownload\n      config: {}\n- id: keep\n  name: keep\n')
  const r = removeLegacyInserts(yaml, before.toString())
  assert.equal(r.changed, true)
  assert.equal(r.removed, 1)
  const after = parseDocument(r.text)
  assert.equal(after.errors.length, 0)
  const data = after.toJS()
  assert.equal(data.length, 1)
  assert.equal(data[0].id, 'keep')
  assert.ok(!r.text.includes('ghd-freedownload'))
  ok('removeLegacyInserts removes only the legacy empty-config insert')
}

// 2. legacy insert + bundle already enabled: remove insert, keep bundle list
{
  const dir = tempProfile()
  const r = healLegacyProfilePatch({ env: { DSH_PROFILE_DIR: dir }, now: () => '20261215-205000' })
  assert.equal(r.changed, true)
  assert.equal(r.removed, 1)
  assert.equal(r.restoredBundle, false)
  assert.ok(r.patchBackup && existsSync(r.patchBackup) && existsSync(r.patchBackup) && readFileSync(r.patchBackup, 'utf8').includes('ghd-freedownload'))
  const text = readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8')
  const doc = parseDocument(text)
  assert.equal(doc.errors.length, 0)
  const data = doc.toJS()
  assert.ok(!data.some((x) => x && x.insert && JSON.stringify(x.insert).includes('ghd-freedownload')))
  assert.ok(data.some((x) => x && x.insert && JSON.stringify(x.insert).includes('neighbour-plugin')))
  assert.ok(text.includes('# kept comment'))
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
  assert.ok(pkg.dsh.profile.bundles.includes('dsh-ghd-freedownload'))
  const r2 = healLegacyProfilePatch({ env: { DSH_PROFILE_DIR: dir } })
  assert.equal(r2.changed, false)
  assert.equal(r2.reason, 'nothing-to-do')
  rmSync(dir, { recursive: true, force: true })
  ok('heal removes the legacy block from a real file and is idempotent')
}

// 3. failed uninstall already dropped the bundle: restore the bundle, drop insert
{
  const dir = tempProfile({ bundles: ['dsh-ghd-other'] })
  const r = healLegacyProfilePatch({ env: { DSH_PROFILE_DIR: dir }, now: () => '20261215-205000' })
  assert.equal(r.changed, true)
  assert.equal(r.restoredBundle, true)
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.dsh.profile.bundles, ['dsh-ghd-other', 'dsh-ghd-freedownload'])
  assert.ok(r.pkgBackup && existsSync(r.pkgBackup))
  assert.ok(!readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8').includes('ghd-freedownload'))
  rmSync(dir, { recursive: true, force: true })
  ok('heal restores dsh.profile.bundles when a failed uninstall had removed it')
}

// 4. config has real settings: never delete it
{
  const dir = tempProfile()
  writeFileSync(path.join(dir, 'cordis.patch.yml'), [
    '- insert:',
    '    - id: ghd-freedownload',
    '      name: dsh-ghd-freedownload',
    '      config:',
    '        custom: true',
    '',
  ].join('\n'))
  const before = readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8')
  const r = healLegacyProfilePatch({ env: { DSH_PROFILE_DIR: dir } })
  assert.equal(r.changed, false)
  assert.equal(readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8'), before)
  rmSync(dir, { recursive: true, force: true })
  ok('a legacy-looking row with custom config is left untouched')
}

// 5. not a profile dependency: skip completely
{
  const dir = tempProfile({ dep: false })
  const before = readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8')
  const r = healLegacyProfilePatch({ env: { DSH_PROFILE_DIR: dir } })
  assert.equal(r.changed, false)
  assert.equal(r.reason, 'not-a-profile-dependency')
  assert.equal(readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8'), before)
  rmSync(dir, { recursive: true, force: true })
  ok('profile without this dependency is untouched')
}

// 6. real saved pre-fix profile backup (our machine) parses and gets clean
{
  const backup = 'C:/Users/Administrator/.dsh/profiles/desktop/cordis.patch.yml.bak-ghdfix-20261215-2040'
  if (existsSync(backup)) {
    const yaml = await import('yaml')
    const text = readFileSync(backup, 'utf8')
    const r = removeLegacyInserts(yaml, text)
    assert.equal(r.changed, true)
    assert.equal(r.removed, 1)
    const after = parseDocument(r.text)
    assert.equal(after.errors.length, 0)
    const data = after.toJS()
    assert.ok(!JSON.stringify(data).includes('dsh-ghd-freedownload'))
    assert.ok(JSON.stringify(data).includes('action-cards'))
    assert.ok(JSON.stringify(data).includes('ui-cua'))
    ok('the real pre-fix profile patch (test fixture) cleans to valid YAML')
  }
}

console.log(`RESULT ${n}/6`)
void readdirSync
