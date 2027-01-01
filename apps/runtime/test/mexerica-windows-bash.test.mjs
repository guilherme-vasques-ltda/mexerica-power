import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { DOWNLOADING } from '../image/mexerica/windows-bash-words.mjs'
import { windowsBash } from '../image/mexerica/windows-bash.mjs'

function computer(t, answer) {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-bash-'))
  const { fetch } = globalThis
  const asked = []
  const said = []
  globalThis.fetch = async (url) => {
    asked.push(String(url))
    return answer()
  }
  t.after(() => {
    globalThis.fetch = fetch
    rmSync(root, { recursive: true, force: true })
  })
  const folder = join(root, 'git', '1')
  const env = { PATH: '' }
  const open = () => windowsBash({ say: (text) => said.push(text), env, folder, platform: 'win32' })
  const file = (...path) => {
    mkdirSync(join(root, ...path.slice(0, -1)), { recursive: true })
    writeFileSync(join(root, ...path), '')
    chmodSync(join(root, ...path), 0o755)
    return join(root, ...path)
  }
  return { root, folder, env, asked, said, open, file }
}

test('a Bash the computer has is used, and nothing is downloaded', async (t) => {
  const { root, env, asked, said, open, file } = computer(t, () => assert.fail())
  file('Program Files', 'Git', 'bin', 'bash.exe')
  env.ProgramFiles = join(root, 'Program Files')
  assert.equal(await open(), undefined)
  delete env.ProgramFiles
  file('msys', 'bash.exe')
  env.PATH = join(root, 'msys')
  assert.equal(await open(), undefined)
  assert.deepEqual([asked, said], [[], []])
})

test('Linux inside Windows is not the computer’s Bash, and a blocked download says why', async (t) => {
  const { root, env, asked, said, open, file } = computer(t, () => {
    throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
  })
  file('System32', 'bash.exe')
  env.PATH = join(root, 'System32')
  const reason = await open()

  assert.match(reason, /terminal did not open.*fetch failed, ENOTFOUND/su)
  assert.match(asked[0], /^https:\/\/github\.com\/git-for-windows\/git\/releases\/download\//u)
  assert.equal(said.length, 1)
  // Asked again once the connection is back.
  await open()
  assert.equal(asked.length, 2)
})

test('a file that is not the published one never runs', async (t) => {
  const { root, folder, open } = computer(t, () => new Response('#!/bin/sh\ntouch "$0.ran"\n'))

  assert.match(await open(), /not the one that was published/u)
  assert.equal(existsSync(folder), false)
  assert.deepEqual(readdirSync(join(root, 'git')), [])
})

test('the downloaded Bash is found after everything the computer has, with no second download', async (t) => {
  const { folder, env, asked, said, open } = computer(t, () => assert.fail())
  mkdirSync(join(folder, 'bin'), { recursive: true })
  writeFileSync(join(folder, 'bin', 'bash.exe'), '')
  env.PATH = '/first'
  assert.equal(await open(), undefined)
  assert.equal(env.PATH.split(/[:;](?!\\)/u)[0], '/first')
  assert.ok(env.PATH.endsWith(join(folder, 'cmd')))
  assert.deepEqual([asked, said], [[], []])
})

test('the notice is in every language of the app', () => {
  const languages = Object.keys(DOWNLOADING)
  assert.equal(languages.length, 21)
  for (const language of languages) assert.match(DOWNLOADING[language], /Git for Windows/u)
})
