import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { PROVIDERS, agentEnv } from '../image/acp-shim.mjs'
import { ownFolderLaunch } from '../image/mexerica/own-folder.mjs'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'own-folder-')))
const folder = (name) => {
  mkdirSync(join(root, name), { recursive: true })
  return join(root, name)
}
const env = {
  MEXERICA_OWN_FOLDER: '1',
  NUPHOS_RUNTIME_WORKSPACE: folder('workspace'),
  NUPHOS_SESSION_HOME: folder('home'),
  XDG_CONFIG_HOME: folder('config'),
}
const cli = { MEXERICA_CONFINE_CLI: '/opt/mexerica' }
test.after(() => rmSync(root, { recursive: true, force: true }))

test('an Agent held to its folder starts through the computer’s own CLI', () => {
  const held = ownFolderLaunch(['opencode', 'acp'], env, env.NUPHOS_RUNTIME_WORKSPACE, cli)

  assert.deepEqual(held.command, [
    '/opt/mexerica',
    'confine',
    ...['workspace', 'home', 'config'].flatMap((name) => ['--write', join(root, name)]),
    '--',
    'opencode',
    'acp',
  ])
  assert.equal(held.env.TMPDIR, join(root, 'home', 'tmp'))
  assert.ok(existsSync(held.env.TMPDIR))
})

test('with no CLI to hold it, it does not start; with no limit asked for, nothing changes', () => {
  assert.throws(() => ownFolderLaunch(['opencode'], env, root, {}), /own folder/)
  const free = { HOME: root }
  assert.deepEqual(ownFolderLaunch(['opencode'], free, root, cli), {
    command: ['opencode'],
    env: free,
  })
})

test('OpenCode is denied other folders, for every agent it has, only in such a session', () => {
  const runtime = {
    HOME: folder('runtime'),
    NUPHOS_RUNTIME_WORKSPACE: env.NUPHOS_RUNTIME_WORKSPACE,
  }
  const config = (session) =>
    JSON.parse(agentEnv('opencode', { env: session }, runtime).OPENCODE_CONFIG_CONTENT)
  const held = config({ NUPHOS_SESSION_ID: 'a', MEXERICA_OWN_FOLDER: '1' })
  const rule = { '*': 'deny', [`${env.NUPHOS_RUNTIME_WORKSPACE}/*`]: 'ask' }

  for (const holder of [held, ...Object.values(held.agent).filter((agent) => agent.permission)])
    assert.deepEqual(holder.permission.external_directory, rule)
  assert.equal(config({ NUPHOS_SESSION_ID: 'a' }).permission.external_directory, undefined)
  const { boundTo } = PROVIDERS.opencode
  assert.notEqual(boundTo({}, []), boundTo({ MEXERICA_OWN_FOLDER: '1' }, []))
})
