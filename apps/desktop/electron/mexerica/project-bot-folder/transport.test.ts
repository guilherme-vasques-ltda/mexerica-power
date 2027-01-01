import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { projectFolderTransport } from './transport.ts'

import type { ProjectFolderGrant } from './transport.ts'

const META = 'ai.mexerica/projectFolder'
const grant = (over: Partial<ProjectFolderGrant> = {}) => ({
  userId: 'ana',
  teamId: 'team',
  sessionId: 'one',
  projectId: 'project',
  folder: 'loja',
  apart: [],
  expiresAt: Date.now() + 10_000,
  ...over,
})
const message = (given?: object, typed = 'Look', conversation = 'one') =>
  JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'session/prompt',
    params: {
      sessionId: 'inner',
      prompt: [{ type: 'text', text: typed }],
      _meta: {
        ...(given ? { [META]: given } : {}),
        'dev.openab/sessionMeta': {
          'ai.nuphos/codex': { env: { NUPHOS_SESSION_ID: conversation } },
        },
      },
    },
  })

function setup(find: (given: ProjectFolderGrant) => Promise<string | undefined>) {
  const log: string[] = []
  const send = projectFolderTransport(
    (data) => {
      const { method, params } = JSON.parse(data) as {
        method: string
        params?: { prompt?: { text: string }[] }
      }

      assert.equal(data.includes(META), false)
      log.push([method, ...(params?.prompt ?? []).map(({ text }) => text)].join(' | '))
    },
    {
      find,
      keep: (conversation, root) => log.push(`keep ${conversation ?? '-'} ${root ?? 'nothing'}`),
    },
    () => log.push('closed'),
  )

  return { log, send }
}

test('a message with a grant reaches the Agent once its folder is in place, and the next one without', async () => {
  const { log, send } = setup(async () => '/work/loja')

  send(message(grant()))
  assert.deepEqual(log, [])
  await setImmediate()
  send(message())
  assert.deepEqual(log, [
    'keep one /work/loja',
    'session/prompt | This project\'s folder on this computer is "/work/loja". For this message you may work in it. | Look',
    'keep one nothing',
    'session/prompt | Look',
  ])
})

test('whatever comes while the folder is looked for keeps its place, and the message goes without it', async () => {
  let found: (folder: string) => void = () => {}
  const looked = new Promise<string>((resolve) => {
    found = resolve
  })
  const { log, send } = setup(() => looked)

  send(message(grant()))
  send('{"method":"session/cancel"}')
  found('/work/loja')
  await setImmediate()
  assert.deepEqual(log, ['keep one nothing', 'session/prompt | Look', 'session/cancel'])
})

test('a grant that is late, of another conversation or refused here gives nothing', async () => {
  const asked: string[] = []
  const { log, send } = setup(async ({ projectId }) => {
    asked.push(projectId)
    if (projectId === 'broken') throw new Error('unreadable')

    return undefined
  })

  for (const over of [
    { expiresAt: Date.now() - 1 },
    { expiresAt: Date.now() + 60_000 },
    { sessionId: 'two' },
    { apart: [1] as never },
    { projectId: 'refused' },
    { projectId: 'broken' },
  ]) {
    send(message(grant(over)))
    await setImmediate()
  }
  assert.deepEqual(asked, ['refused', 'broken'])
  assert.deepEqual([...new Set(log)], ['keep one nothing', 'session/prompt | Look'])
})

test('a command of the Agent’s own is sent as it was typed', async () => {
  const { log, send } = setup(async () => '/work/loja')

  send(message(grant(), '/compact'))
  await setImmediate()
  assert.deepEqual(log, ['keep one /work/loja', 'session/prompt | /compact'])
})
