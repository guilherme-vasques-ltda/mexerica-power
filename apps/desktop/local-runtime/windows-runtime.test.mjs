import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { Arch } from 'electron-builder'

import { addWindowsRuntime, runtimeIn } from './mexerica/windows-runtime.mjs'

function scratch(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'windows-runtime-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))

  return dir
}

function studio(root, files) {
  for (const file of files) {
    const at = path.join(root, 'VC/Redist/MSVC', file, 'vcruntime140.dll')

    mkdirSync(path.dirname(at), { recursive: true })
    writeFileSync(at, file)
  }

  return root
}

test('the newest release runtime for the arch goes beside what loads it', (t) => {
  const dir = scratch(t)
  const vs = studio(path.join(dir, 'vs'), [
    '14.9.1/x64/Microsoft.VC143.CRT',
    '14.44.35211/x64/Microsoft.VC143.CRT',
    '14.44.35211/arm64/Microsoft.VC143.CRT',
    '14.44.35211/debug_nonredist/x64/Microsoft.VC143.DebugCRT',
    'v143/x64/Microsoft.VC143.CRT',
  ])
  const resources = path.join(dir, 'resources')
  const places = [
    'local-runtime',
    'app.asar.unpacked/node_modules/@napi-rs/keyring-win32-x64-msvc',
  ].map((place) => path.join(resources, place))

  for (const place of places) mkdirSync(place, { recursive: true })
  addWindowsRuntime(resources, Arch.x64, [path.join(dir, 'empty'), vs])

  for (const place of places)
    assert.equal(
      readFileSync(path.join(place, 'vcruntime140.dll'), 'utf8'),
      '14.44.35211/x64/Microsoft.VC143.CRT',
    )
  assert.match(runtimeIn(vs, 'arm64'), /arm64/u)
})

test('a build without the runtime stops instead of shipping an app that cannot open its Agents', (t) => {
  assert.throws(() => addWindowsRuntime(scratch(t), Arch.x64, [scratch(t)]), /was not found/u)
})
