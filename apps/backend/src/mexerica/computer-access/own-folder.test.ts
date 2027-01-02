import { expect, test } from 'bun:test'

import { sessionMeta } from '@/lib/claude-code-preview/openab-acp-session'
import { previewSessionPrincipalChanged } from '@/lib/claude-code-preview/session-context'

import { assertOwnFolder, ownFolderEnv, refuseUnheld } from './own-folder'
import { OWN_FOLDER_ENV } from './own-folder-env'

const PC = 'local_ana_pc-1_opencode'
const shared = async () => true
const own = async () => false
const on = { [OWN_FOLDER_ENV]: 'bia' }
const says = (version: string) => async () => ({
  agentCapabilities: { _meta: { 'dev.openab/adapterVersion': version } },
})
const ready = says('opencode@acp-shim+mexerica-plan-first.1+mexerica-own-folder.1')

test('only the Agent of a person who does not manage the computer is held to its folder', async () => {
  expect(await ownFolderEnv('chat-1', PC, async () => 'bia')).toEqual(on)
  expect(await ownFolderEnv('chat-1', PC, async () => undefined)).toEqual({})
  expect(await ownFolderEnv('chat-1', 'cloud-1', async () => 'bia')).toEqual({})
})

test('it starts only where the computer says it can hold it, with an AI proved to stay there', async () => {
  const start = (provider: string, env: Record<string, string>, initialize = ready) =>
    assertOwnFolder('chat-1', { provider, runtimeId: PC }, env, initialize, shared)
  const refused = { code: 'own_folder_unavailable' }

  await start('opencode', on)
  await start('pi', on, says('pi-acp@0.0.34+mexerica-own-folder.1'))
  await expect(start('opencode', on, says('opencode@acp-shim'))).rejects.toMatchObject(refused)
  await expect(start('opencode', {})).rejects.toMatchObject(refused)
  await expect(start('codex', on)).rejects.toMatchObject(refused)
  await assertOwnFolder('chat-1', { provider: 'codex', runtimeId: PC }, {}, says('codex'), own)
})

test('who stops managing it mid-turn is refused until the Agent starts again in its folder', async () => {
  await assertOwnFolder('chat-2', { provider: 'opencode', runtimeId: PC }, {}, ready, own)
  expect(await refuseUnheld('chat-2', own)).toBe(false)
  expect(await refuseUnheld('chat-2', shared)).toBe(true)
  expect(await refuseUnheld('chat-2', () => Promise.reject(new Error('down')))).toBe(true)
  await assertOwnFolder('chat-2', { provider: 'opencode', runtimeId: PC }, on, ready, shared)
  expect(await refuseUnheld('chat-2', shared)).toBe(false)
  await assertOwnFolder('chat-2', { provider: 'opencode', runtimeId: PC }, {}, ready, own)
  expect(await refuseUnheld('chat-2', shared)).toBe(true)
})

test('a live session is opened again when the limit starts or ends', () => {
  const session = (env: Record<string, string>) => ({ userId: 'bia', runtime: { env } })

  expect(previewSessionPrincipalChanged(session({}), 'bia', { env: on })).toBe(true)
  expect(previewSessionPrincipalChanged(session(on), 'bia', { env: {} })).toBe(true)
  expect(previewSessionPrincipalChanged(session(on), 'bia', { env: on })).toBe(false)
})

test('a folder chosen for the conversation never reaches the computer under the limit', () => {
  const folder = (env: Record<string, string>) =>
    JSON.stringify(
      sessionMeta(undefined, { provider: 'opencode', env, workingDirectory: '/srv/all' }),
    )

  expect(folder({})).toContain('/srv/all')
  expect(folder(on)).not.toContain('/srv/all')
})
