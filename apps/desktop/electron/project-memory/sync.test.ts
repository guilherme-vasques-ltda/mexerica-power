// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import type { ProjectCommand, SharedCommand } from '../../src/mexerica/project-memory/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

test('only reviewed content crosses IPC to the server and a revoked link never falls back to local shared text', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'project-sync-'))
  const folder = path.join(root, 'private')
  const team = '1'.repeat(24)
  const id = '2'.repeat(24)
  const other = '3'.repeat(24)
  const account = { userId: 'owner', api: 'https://test', signal: new AbortController().signal }
  const remoteEvents: string[] = []
  const writes: unknown[] = []
  const urls: string[] = []
  let revoked = false
  let mismatch = false
  const delayed: { until?: Promise<void> } = {}
  let started: (() => void) | undefined
  const content = {
    name: 'Titanos',
    note: 'Billing review in April',
    decisions: ['Quarterly billing was approved'],
  }
  const grant = { id: other, role: 'reader' as const }

  await mkdir(folder)
  t.after(() => rm(root, { recursive: true, force: true }))
  t.mock.module('electron', { namedExports: { app: { getPath: () => root } } })
  t.mock.module('../account-request.ts', {
    namedExports: { stillCurrent: () => account.signal.throwIfAborted() },
  })
  t.mock.module('../main/dialogs.ts', { namedExports: { pickPaths: async () => [folder] } })
  t.mock.module('../agent/http.ts', {
    namedExports: {
      agentAccount: async () => account,
      callJson: async (
        method: string,
        url: string,
        body: unknown,
        _timeout: number,
        context: unknown,
      ) => {
        assert.equal(context, account)
        urls.push(`${method} ${url}`)
        if (url.includes('/drive/')) {
          await Promise.resolve()
          remoteEvents.push('drive completed')
          throw new Error('Unavailable')
        }
        remoteEvents.push('shared started')
        if (method === 'PATCH')
          throw Object.assign(new Error('Conflict'), { code: 'project_conflict' })
        if (method === 'POST') writes.push(body)
        if (revoked) throw new Error('Unavailable')
        started?.()
        await delayed.until

        return {
          ...content,
          id: mismatch ? other : id,
          role: 'owner',
          grants: [grant],
          revision: 1,
        }
      },
    },
  })
  const { projectMemoryChannels, projectPromptMemory } = await import('./service.ts')
  const command = (cmd: ProjectCommand) =>
    projectMemoryChannels['mexerica:projectMemory']({} as IpcMainInvokeEvent, team, cmd)
  const send = (request: SharedCommand) => command({ kind: 'sync', request })
  const privateData = {
    folders: [folder],
    wikiId: 'hidden',
    sessionId: 'chat',
    messageId: 'reply',
    secret: 'private note',
  }
  const selected = { ...content, ...privateData }
  const collaborator = { ...grant, ...privateData }
  const created = await send({ action: 'create', content: selected, grants: [collaborator] })

  assert.equal(created.shared?.id, id)
  assert.deepEqual(writes, [{ content, grants: [grant] }])
  assert.equal((await send({ action: 'edit', id, revision: 1, content })).conflict, true)
  assert.equal(
    (
      await send({
        action: 'create',
        content: { ...content, note: '/Users/alice/project' },
        grants: [],
      })
    ).sensitive,
    true,
  )
  await assert.rejects(send({ action: 'read', id: '../secret' }))
  await assert.rejects(
    send({
      action: 'create',
      content: { ...content, decisions: [privateData as unknown as string] },
      grants: [],
    }),
  )
  assert.equal(urls.length, 2)
  await command({ kind: 'pick' })
  const local = {
    id: '',
    revision: '',
    name: 'Local',
    note: 'Local details',
    enabled: true,
    folders: [folder],
    personalId: '',
    wikiId: '',
    sharedId: id,
  }

  revoked = true
  await assert.rejects(command({ kind: 'save', project: local }))
  assert.deepEqual((await command({ kind: 'list' })).projects, [])
  revoked = false
  const saved = (await command({ kind: 'save', project: local })).projects[0]
  const task = {
    teamId: team,
    userId: account.userId,
    path: folder,
    sessionId: 'task',
    query: 'Billing schedule',
  }
  const recall = () => projectPromptMemory(task)

  assert.equal(saved.sharedId, id)
  const embedded = { ...content, note: `Local workspace at ${folder}` }

  assert.equal((await send({ action: 'create', content: embedded, grants: [] })).sensitive, true)
  assert.equal(writes.length, 1)
  urls.length = 0
  assert.match((await recall()) ?? '', /Quarterly billing was approved/)
  revoked = true
  const limited = await recall()

  assert.match(limited ?? '', /Local details/)
  assert.doesNotMatch(limited ?? '', /April|Quarterly|Titanos/)
  revoked = false
  mismatch = true
  assert.doesNotMatch((await recall()) ?? '', /April|Quarterly|Titanos/)
  assert.deepEqual(urls, Array(3).fill(`GET /agent/teams/${team}/shared-projects/${id}`))
  const dir = path.join(root, 'project-memory')
  const file = await readFile(path.join(dir, (await readdir(dir))[0]), 'utf8')

  assert.doesNotMatch(file, /April|Quarterly|Titanos/)
  mismatch = false
  const coupled = (await command({ kind: 'save', project: { ...saved, wikiId: 'reference' } }))
    .projects[0]

  remoteEvents.length = 0
  assert.match(
    (await projectPromptMemory({ ...task, query: 'What do we know?' })) ?? '',
    /Quarterly billing was approved/,
  )
  assert.deepEqual(remoteEvents, ['shared started', 'drive completed'])
  const restored = (await command({ kind: 'save', project: { ...coupled, wikiId: '' } }))
    .projects[0]
  const waiting = new Promise<void>((resolve) => {
    started = resolve
  })
  let finish: () => void = () => {}

  delayed.until = new Promise<void>((resolve) => {
    finish = resolve
  })
  const pending = recall()

  await waiting
  await command({ kind: 'save', project: { ...restored, sharedId: undefined } })
  finish()
  assert.equal(await pending, undefined)
  urls.length = 0
  assert.doesNotMatch((await recall()) ?? '', /April|Quarterly|Titanos/)
  assert.deepEqual(urls, [])
})
