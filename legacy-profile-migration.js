/**
 * One-time self-heal for profiles that still have the pre-bundle manual insert:
 *
 *   - insert:
 *       - id: ghd-freedownload
 *         name: dsh-ghd-freedownload
 *         config: {}
 *
 * DSH 1.6+ ships the same row in the bundle's own cordis.patch.yml. A profile
 * that keeps both copies gets an extra live loader entry, which makes the
 * plugin manager refuse to remove/update the bundle with "bundle-in-use".
 *
 * When this plugin is actually running we can see that profile, so cleanup
 * needs no user action. We only touch the exact legacy row when:
 *   - it has no settings (config: {} / missing);
 *   - this package is still a profile dependency;
 *   - we are in a real profile directory (DSH_PROFILE_DIR).
 * We back up both files before writing. If the failed uninstall had already
 * dropped us from `dsh.profile.bundles`, we restore that one entry as well so
 * the next load uses the normal bundle path (and the manual row is gone).
 * Mistakes are non-fatal: this module returns a result for the caller to log.
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

export const PACKAGE_NAME = 'dsh-ghd-freedownload'
export const LEGACY_ID = 'ghd-freedownload'

function tryLoadYaml() {
  try {
    return createRequire(import.meta.url)('yaml')
  } catch {
    return null
  }
}

function scalarValue(node) {
  return node && typeof node === 'object' && 'value' in node && typeof node.value !== 'object'
    ? node.value
    : undefined
}

function getMapValue(map, key) {
  if (!map || !Array.isArray(map.items)) return undefined
  const pair = map.items.find((p) => p && p.key && scalarValue(p.key) === key)
  return pair ? pair.value : undefined
}

function isEmptyConfig(node) {
  if (node == null) return true
  if (typeof node === 'object' && Array.isArray(node.items)) return node.items.length === 0
  if (typeof node === 'object' && 'value' in node) {
    return node.value === null || node.value === undefined || (typeof node.value === 'string' && node.value.trim() === '')
  }
  return false
}

function isLegacyEntry(yaml, node) {
  if (!yaml.isMap(node)) return false
  const name = scalarValue(getMapValue(node, 'name'))
  const id = scalarValue(getMapValue(node, 'id'))
  const matches = (typeof name === 'string' && name.trim() === PACKAGE_NAME)
    || (name === undefined && typeof id === 'string' && id.trim() === LEGACY_ID)
  return matches && isEmptyConfig(getMapValue(node, 'config'))
}

function stampNow() {
  return new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
}

function backupName(file, stamp) {
  let candidate = `${file}.bak-ghdfreedownload-${stamp}`
  for (let i = 1; existsSync(candidate); i += 1) candidate = `${file}.bak-ghdfreedownload-${stamp}-${i}`
  return candidate
}

/**
 * Remove matching legacy rows from a YAML text.
 * Exported for tests; returns {changed, text, removed}.
 */
export function removeLegacyInserts(yaml, text) {
  const doc = yaml.parseDocument(text)
  if (doc.errors && doc.errors.length > 0) return {changed: false, text, removed: 0, error: String(doc.errors[0].message)}
  if (!yaml.isSeq(doc.contents)) return {changed: false, text, removed: 0}

  let removed = 0
  const top = doc.contents
  for (let i = top.items.length - 1; i >= 0; i -= 1) {
    const topItem = top.items[i]
    if (!yaml.isMap(topItem) || !Array.isArray(topItem.items)) continue
    let seq
    let insertIndex = -1
    for (let p = 0; p < topItem.items.length; p += 1) {
      const pair = topItem.items[p]
      if (pair && pair.key && scalarValue(pair.key) === 'insert' && yaml.isSeq(pair.value)) {
        seq = pair.value
        insertIndex = p
        break
      }
    }
    if (!seq) continue
    for (let j = seq.items.length - 1; j >= 0; j -= 1) {
      if (isLegacyEntry(yaml, seq.items[j])) {
        seq.items.splice(j, 1)
        removed += 1
      }
    }
    if (seq.items.length === 0 && insertIndex >= 0) topItem.items.splice(insertIndex, 1)
    if (topItem.items.length === 0) top.items.splice(i, 1)
  }
  if (removed === 0) return {changed: false, text, removed: 0}
  return {changed: true, text: doc.toString({lineWidth: 0}), removed}
}

/**
 * @param {{env?: Record<string,string|undefined>, now?: () => string}} [options]
 * @returns {{changed:boolean, reason?:string, removed?:number, backup?:string, restoredBundle?:boolean, error?:string}}
 */
export function healLegacyProfilePatch(options = {}) {
  const env = options.env || process.env
  const profileDir = env.DSH_PROFILE_DIR
  if (!profileDir) return {changed: false, reason: 'no-profile'}
  const pkgFile = path.join(profileDir, 'package.json')
  const patchFile = path.join(profileDir, 'cordis.patch.yml')
  if (!existsSync(pkgFile) || !existsSync(patchFile)) return {changed: false, reason: 'profile-files-missing'}

  let pkg
  try {
    pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  } catch (error) {
    return {changed: false, reason: 'package-json-unreadable', error: String(error && error.message || error)}
  }
  if (!pkg || !pkg.dependencies || typeof pkg.dependencies[PACKAGE_NAME] !== 'string') {
    return {changed: false, reason: 'not-a-profile-dependency'}
  }
  const bundleList = pkg.dsh && pkg.dsh.profile && Array.isArray(pkg.dsh.profile.bundles)
    ? pkg.dsh.profile.bundles
    : null
  if (!bundleList) return {changed: false, reason: 'no-profile-bundles'}

  let text
  try {
    text = readFileSync(patchFile, 'utf8')
  } catch (error) {
    return {changed: false, reason: 'patch-unreadable', error: String(error && error.message || error)}
  }
  const yaml = tryLoadYaml()
  if (!yaml) return {changed: false, reason: 'yaml-unavailable'}

  const cleaned = removeLegacyInserts(yaml, text)
  if (cleaned.error) return {changed: false, reason: 'patch-parse-error', error: cleaned.error}
  const needsBundle = !bundleList.includes(PACKAGE_NAME)
  if (!cleaned.changed && !needsBundle) return {changed: false, reason: 'nothing-to-do'}
  if (!cleaned.changed) return {changed: false, reason: 'no-legacy-insert'}

  const stamp = options.now ? options.now() : stampNow()
  const patchBackup = backupName(patchFile, stamp)
  copyFileSync(patchFile, patchBackup)
  let pkgBackup = null
  try {
    if (needsBundle) {
      pkgBackup = backupName(pkgFile, stamp)
      copyFileSync(pkgFile, pkgBackup)
      pkg.dsh.profile.bundles = [...bundleList, PACKAGE_NAME]
    }
    writeFileSync(patchFile, cleaned.text, 'utf8')
    if (needsBundle) writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
  } catch (error) {
    // Best effort: put the original patch back if writing the new one failed.
    try { writeFileSync(patchFile, text, 'utf8') } catch { /* leave backup as the fallback */ }
    return {changed: false, reason: 'write-failed', error: String(error && error.message || error), backup: patchBackup}
  }
  return {
    changed: true,
    removed: cleaned.removed,
    restoredBundle: needsBundle,
    patchBackup,
    pkgBackup,
  }
}

/** Silent, best-effort entry used by index.js apply(). Never throws. */
export function autoHealLegacyProfile() {
  try {
    const result = healLegacyProfilePatch()
    if (result && result.changed) {
      try {
        console.warn('[dsh-ghd-freedownload] cleaned legacy manual insert from profile config',
          JSON.stringify({removed: result.removed, restoredBundle: result.restoredBundle, patchBackup: result.patchBackup}))
      } catch { /* logging must never break the plugin */ }
    }
    return result
  } catch (error) {
    try { console.warn('[dsh-ghd-freedownload] legacy profile cleanup skipped:', String(error && error.message || error)) } catch { /* ignore */ }
    return {changed: false, reason: 'exception', error: String(error && error.message || error)}
  }
}
