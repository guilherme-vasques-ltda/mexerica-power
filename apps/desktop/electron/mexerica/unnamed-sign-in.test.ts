import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import yaml from 'js-yaml'

import { isBuiltIn, readSignInFile, usableOn } from './unnamed-sign-in.ts'

test('the built-in backend is known by its host, however it is spelt', () => {
  assert.equal(isBuiltIn('https://api.mexerica.app'), true)
  assert.equal(isBuiltIn(' https://api.mexerica.app./v1 '), true)
  assert.equal(isBuiltIn('http://api.mexerica.app:8080'), true)
  assert.equal(isBuiltIn('https://api.nuphos.ai'), false)
  assert.equal(isBuiltIn('https://api.mexerica.app.example.com'), false)
  assert.equal(isBuiltIn('not a url'), false)
})

test('the built-in backend takes only a sign-in that names its backend', () => {
  assert.equal(usableOn({ token: 'tok-old' }, 'https://api.mexerica.app'), false)
  assert.equal(usableOn({ api: 'https://api.mexerica.app' }, 'https://api.mexerica.app'), true)
  assert.equal(usableOn({ token: 'tok-old' }, 'https://nuphos.example.com'), true)
})

test('a file with no unnamed sign-in is read without being written', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mexerica-sign-in-'))
  const file = path.join(dir, 'desktop.yaml')
  const named = { api: 'https://api.mexerica.app', token: 'tok-1' }

  assert.equal(await readSignInFile(file, 'https://api.mexerica.app'), null)
  await fs.writeFile(file, yaml.dump(named))
  const before = (await fs.stat(file)).mtimeMs

  assert.deepEqual(await readSignInFile(file, 'https://api.mexerica.app'), named)
  assert.equal((await fs.stat(file)).mtimeMs, before)

  await fs.writeFile(file, yaml.dump({ token: 'tok-old' }))
  assert.deepEqual(await readSignInFile(file, 'https://nuphos.example.com'), { token: 'tok-old' })
  assert.deepEqual(await readSignInFile(file, 'https://api.mexerica.app'), {})
  assert.deepEqual(yaml.load(await fs.readFile(file, 'utf8')), {})
})
