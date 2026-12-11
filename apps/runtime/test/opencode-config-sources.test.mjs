// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { openCodeAcceptsPure, readOpenCodeConfig } from '../image/opencode-session.mjs'

const bridge = { provider: { bridge: { npm: 'x', options: { baseURL: 'http://127.0.0.1:1' } } } }

function fake(outputs) {
  const calls = []
  const run = async (_file, args) => {
    calls.push(args)
    const out = outputs(args)
    if (out instanceof Error) throw out
    return { stdout: JSON.stringify(out) }
  }
  return { run, calls }
}

test('1.x: the merged configuration from debug config --pure is used as is', async () => {
  const { run, calls } = fake(() => bridge)
  assert.deepEqual(await readOpenCodeConfig('opencode', {}, '/tmp', run), bridge)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('--pure'))
})

test('2.x: --pure is rejected and the listed sources are merged, inline content last', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'oc-'))
  const global = join(dir, 'global.json')
  const project = join(dir, 'opencode.jsonc')
  await writeFile(global, '{"model":"a/b","provider":{"p":{"name":"G"}}}')
  await writeFile(project, '{\n // c\n "model":"project/m", "provider":{"p":{"npm":"n"}},\n}')
  const sources = [
    { type: 'global', path: global },
    { type: 'project', path: project },
    { type: 'env' },
  ]
  const { run, calls } = fake((args) =>
    args.includes('--pure') ? new Error('Unrecognized flag: --pure') : sources,
  )
  const env = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: 'bridge/m' }) }
  const config = await readOpenCodeConfig('opencode', env, dir, run)
  assert.equal(calls.length, 2)
  assert.deepEqual(config, { model: 'bridge/m', provider: { p: { name: 'G', npm: 'n' } } })
})

test('2.x: an unreadable or pathless source fails closed', async () => {
  for (const sources of [[{ type: 'file', path: '/nonexistent/opencode.json' }], [{ type: 'x' }]]) {
    const { run } = fake((args) => (args.includes('--pure') ? new Error('flag') : sources))
    await assert.rejects(
      readOpenCodeConfig('opencode', {}, '/tmp', run),
      /Could not validate the effective OpenCode configuration/u,
    )
  }
})

test('a command that fails both ways fails closed', async () => {
  const { run } = fake(() => new Error('boom'))
  await assert.rejects(readOpenCodeConfig('opencode', {}, '/tmp', run), /Could not validate/u)
})

test('--pure is passed only to OpenCode 1.x; an unknown version keeps it', async () => {
  const version = (out) => async () =>
    out instanceof Error ? Promise.reject(out) : { stdout: out }
  assert.equal(await openCodeAcceptsPure('opencode', {}, version('1.14.25\n')), true)
  assert.equal(await openCodeAcceptsPure('opencode', {}, version('2.5.1\n')), false)
  assert.equal(await openCodeAcceptsPure('opencode', {}, version('opencode v2.5.1\n')), false)
  assert.equal(await openCodeAcceptsPure('opencode', {}, version('opencode v2.4.3\n')), false)
  assert.equal(await openCodeAcceptsPure('opencode', {}, version('opencode v1.14.25\n')), true)
  assert.equal(await openCodeAcceptsPure('opencode', {}, version(new Error('x'))), true)
  assert.equal(await openCodeAcceptsPure('opencode', {}, version('dev\n')), true)
})
