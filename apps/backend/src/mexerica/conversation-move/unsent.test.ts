import { describe, expect, test } from 'bun:test'

import { unsentChanges } from './unsent'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'

const source = 'local_user-1_device-1'
const target = 'local_user-1_device-2'
const workspace = { kind: 'folder' as const, path: '/Users/dev/project', runtimeId: source }
const conversation = { teamId: 'team-1', runtimeId: source, workspace }
const capable = async () => ({ unsentCheck: true }) as LocalRuntimeStatus
const answering = (reply: string) => ({ status: capable, ask: async () => reply })
const read = (deps: Parameters<typeof unsentChanges>[3], moving = conversation) =>
  unsentChanges(moving, target, 'user-1', deps)

describe('unsentChanges', () => {
  test('clean or changed, asking only about the stored folder', async () => {
    let sent: unknown[] = []

    expect(
      await read({
        status: capable,
        ask: async (runtimeId, input) => {
          sent = [runtimeId, JSON.parse(input)]

          return '{"unsent":{"files":0,"commits":0,"noRemote":false}}'
        },
      }),
    ).toEqual({ state: 'clean' })
    expect(sent).toEqual([source, { action: 'unsentChanges', path: workspace.path }])
    expect(await read(answering('{"unsent":{"files":2,"commits":1,"noRemote":false}}'))).toEqual({
      state: 'changed',
      files: 2,
      commits: 1,
      noRemote: false,
    })
    expect(await read(answering('{"unsent":{"files":0,"commits":0,"noRemote":true}}'))).toEqual({
      state: 'changed',
      files: 0,
      commits: 0,
      noRemote: true,
    })
  })

  test('nothing but the counts leaves', async () => {
    const reply = '{"unsent":{"files":1,"commits":0,"noRemote":false,"names":["a"]},"path":"/x"}'

    expect(await read(answering(reply))).toEqual({
      state: 'changed',
      files: 1,
      commits: 0,
      noRemote: false,
    })
  })

  test('says why it does not know', async () => {
    const unknown = (reason: 'failed' | 'offline' | 'unsupported') => ({
      state: 'unknown' as const,
      reason,
    })

    expect(await read({ status: async () => null })).toEqual(unknown('offline'))
    expect(await read({ status: async () => ({}) as LocalRuntimeStatus })).toEqual(
      unknown('unsupported'),
    )
    for (const reply of ['{"error":"unsent_failed"}', 'not json', '{"unsent":{"files":-1}}'])
      expect(await read(answering(reply))).toEqual(unknown('failed'))
    expect(
      await read({
        status: capable,
        ask: async () => {
          throw new Error('gone')
        },
      }),
    ).toEqual(unknown('failed'))
  })

  test('a project with no folder setting cannot be checked', async () => {
    const project = { teamId: 'team-1', runtimeId: source, mexericaProjectId: 'p' }

    expect(await unsentChanges(project, target, 'user-1')).toEqual({
      state: 'unknown',
      reason: 'failed',
    })
  })

  test('absent on the same computer and without a project folder', async () => {
    const deps = answering('{"unsent":{"files":1,"commits":0,"noRemote":false}}')

    expect(
      await unsentChanges(conversation, 'local_user-1_device-1_codex', 'user-1', deps),
    ).toBeUndefined()
    expect(
      await unsentChanges({ teamId: 'team-1', runtimeId: source }, target, 'user-1', deps),
    ).toBeUndefined()
  })
})
