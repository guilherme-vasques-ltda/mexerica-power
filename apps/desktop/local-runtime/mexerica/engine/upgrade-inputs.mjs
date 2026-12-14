import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function checked(dir, name, expected) {
  const file = path.join(dir, name)
  const stat = lstatSync(file)

  assert.ok(stat.isFile() && stat.nlink === 1 && (stat.mode & 0o333) === 0)
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), expected)

  return { file, bytes: stat.size }
}

// Each trusted source tree supplies its own host and pins. Neither side uses a command on PATH.
export async function installation(desktop) {
  assert.ok(path.isAbsolute(desktop), 'Use the absolute path to apps/desktop')
  const root = realpathSync(desktop)
  const load = (relative) => import(pathToFileURL(path.join(root, relative)))
  const engine = 'electron/main/mexerica/engine/'
  const {
    enginePackage: spec,
    engineVersion: version,
    engineProvider,
  } = await load(engine + 'inventory.ts')
  const target = process.platform + '-' + process.arch
  const resources = path.join(root, 'build/local-runtime', target)
  const dir = path.join(resources, engineProvider)

  assert.equal(engineProvider, 'mexerica-engine')
  assert.ok(spec.targets.includes(target))
  assert.equal(spec.file, 'core.mjs')
  assert.equal(spec.notices, 'THIRD-PARTY-NOTICES.txt')
  assert.equal(realpathSync(dir), dir)
  const { checkDesktopEngine } = await load('local-runtime/mexerica/engine/mac.mjs')
  checkDesktopEngine(resources)
  const { file, bytes } = checked(dir, spec.file, spec.sha256)
  checked(dir, spec.notices, spec.noticesSha256)
  const { EngineHost } = await load(engine + 'host.ts')

  return {
    EngineHost,
    file,
    root,
    target,
    version,
    bytes,
    sha256: spec.sha256,
    noticesSha256: spec.noticesSha256,
  }
}

export function checkPair(before, after) {
  const parts = (version) => {
    assert.match(version, /^\d+\.\d+\.\d+$/u)

    return version.split('.').map(Number)
  }
  const old = parts(before.version)
  const next = parts(after.version)
  const index = old.findIndex((part, i) => part !== next[i])

  assert.equal(before.target, after.target)
  assert.notEqual(before.root, after.root)
  assert.notEqual(before.sha256, after.sha256)
  assert.ok(index !== -1 && old[index] < next[index], 'Expected a newer candidate')
}

export function completed({ tests, pass, skipped, todo, cancelled, fail }) {
  assert.ok(Number.isInteger(pass) && pass > 0 && pass === tests)
  assert.ok(
    [skipped, todo, cancelled, fail].every((n) => n === 0),
    'Incomplete upgrade checks',
  )

  return { pass, skipped }
}
