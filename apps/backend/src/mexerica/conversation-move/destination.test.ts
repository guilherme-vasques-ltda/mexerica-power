import { describe, expect, test } from 'bun:test'

import { machineMemoryState } from '../machine-memory/admission'

import { AppError } from '@/lib/errors'

import { carriedWorkspace, destinationFolder, moveDestination, movedWorkspace } from './destination'

const GB = 1024 ** 3
const path = '/Users/dev/project'
const source = 'local_user-1_device-1'
const target = 'local_user-1_device-2'
const workspace = { kind: 'folder' as const, path, runtimeId: source }
const conversation = { teamId: 'team-1', userId: 'user-1', workspace }
const allowed = { requireTarget: async () => {} }

const answering = (reply: string) => ({
  supports: async () => true,
  ask: async () => reply,
})

describe('destinationFolder', () => {
  test('a conversation with no project folder has nothing to check', async () => {
    expect(await destinationFolder({ teamId: 'team-1' }, target, 'user-1')).toBeNull()
  })

  test('another agent on the same computer keeps the folder without asking', async () => {
    let asked = false
    const folder = await destinationFolder(conversation, 'local_user-1_device-1_codex', 'user-1', {
      supports: async () => true,
      ask: async () => {
        asked = true

        return '{}'
      },
    })

    expect(folder).toEqual({ path, status: 'same' })
    expect(asked).toBe(false)
  })

  test('the destination says whether the folder exists', async () => {
    expect(
      await destinationFolder(conversation, target, 'user-1', answering('{"exists":true}')),
    ).toEqual({ path, status: 'found' })
    expect(
      await destinationFolder(conversation, target, 'user-1', answering('{"exists":false}')),
    ).toEqual({ path, status: 'missing' })
  })

  test('only the stored folder is asked about', async () => {
    let sent = ''

    await destinationFolder(conversation, target, 'user-1', {
      supports: async () => true,
      ask: async (_runtime, input) => {
        sent = input

        return '{"exists":true}'
      },
    })
    expect(JSON.parse(sent)).toEqual({ action: 'folder', path })
  })

  test('an older Desktop, an offline machine or an odd answer is unknown', async () => {
    expect(
      await destinationFolder(conversation, target, 'user-1', {
        supports: async () => false,
        ask: async () => '{"exists":true}',
      }),
    ).toEqual({ path, status: 'unknown' })
    expect(
      await destinationFolder(conversation, target, 'user-1', {
        supports: async () => true,
        ask: async () => {
          throw new Error('offline')
        },
      }),
    ).toEqual({ path, status: 'unknown' })
    expect(
      await destinationFolder(
        conversation,
        target,
        'user-1',
        answering('{"error":"invalid_path"}'),
      ),
    ).toEqual({ path, status: 'unknown' })
    expect(await destinationFolder(conversation, target, 'user-1', answering('not json'))).toEqual({
      path,
      status: 'unknown',
    })
  })

  test('a cloud destination cannot be asked', async () => {
    expect(
      await destinationFolder(
        conversation,
        'cloud-runtime',
        'user-1',
        answering('{"exists":true}'),
      ),
    ).toEqual({ path, status: 'unknown' })
  })
})

describe('carriedWorkspace', () => {
  test('the folder goes along only where it exists', () => {
    expect(carriedWorkspace(conversation, { path, status: 'found' }, target)).toEqual({
      ...workspace,
      runtimeId: target,
    })
    expect(carriedWorkspace(conversation, { path, status: 'same' }, target)?.runtimeId).toBe(target)
    expect(carriedWorkspace(conversation, { path, status: 'missing' }, target)).toBeUndefined()
    expect(carriedWorkspace(conversation, { path, status: 'unknown' }, target)).toBeUndefined()
    expect(carriedWorkspace(conversation, null, target)).toBeUndefined()
    expect(
      carriedWorkspace(conversation, { path: '/other', status: 'found' }, target),
    ).toBeUndefined()
  })
})

describe('moveDestination', () => {
  const reading =
    (usedGb: number, limit = { enabled: true, percent: 90 }) =>
    async () => ({
      metrics: {
        sampledAt: new Date().toISOString(),
        cpuPercent: 10,
        memory: { used: usedGb * GB, total: 16 * GB },
        disk: { used: GB, total: 10 * GB },
      },
      metricsStatus: 'live' as const,
      metricsReceivedAt: new Date().toISOString(),
      memoryPercent: (usedGb / 16) * 100,
      memoryLimit: limit,
      memoryLimitAdjustable: true,
      memoryBlocked: (usedGb / 16) * 100 > limit.percent && limit.enabled,
    })

  test('a destination above its RAM limit is blocked', async () => {
    const result = await moveDestination(conversation, target, 'user-1', {
      ...allowed,
      ...answering('{"exists":true}'),
      memory: (runtimeId) => machineMemoryState(runtimeId, reading(15.2)),
    })

    expect(result.memory).toEqual({ percent: 95, limit: 90, blocked: true })
    expect(result.folder).toEqual({ path, status: 'found' })
  })

  test('a destination below its limit, or with the limit off, is not', async () => {
    expect(await machineMemoryState(target, reading(8))).toEqual({
      percent: 50,
      limit: 90,
      blocked: false,
    })
    expect(
      await machineMemoryState(target, reading(15.2, { enabled: false, percent: 90 })),
    ).toEqual({
      percent: 95,
      limit: null,
      blocked: false,
    })
  })

  test('a machine with no reading, or no machine, has no memory state', async () => {
    expect(
      await machineMemoryState(target, async () => ({
        metrics: null,
        metricsStatus: 'offline' as const,
        metricsReceivedAt: null,
      })),
    ).toBeNull()
    expect(await machineMemoryState('cloud-runtime', reading(15))).toBeNull()
  })
})

describe('authorization before anything about the destination is read', () => {
  const probes = () => {
    const seen: string[] = []

    return {
      seen,
      deps: {
        supports: async () => {
          seen.push('presence')

          return true
        },
        ask: async () => {
          seen.push('folder')

          return '{"exists":true}'
        },
        memory: async () => {
          seen.push('memory')

          return null
        },
      },
    }
  }

  test('a reader who does not own the conversation gets no preview and probes nothing', async () => {
    const { seen, deps } = probes()
    const refused = await moveDestination(conversation, target, 'reader', {
      ...deps,
      requireTarget: async () => {
        seen.push('target')
      },
    }).catch((error: unknown) => error)

    expect((refused as AppError).code).toBe('conversation_read_only')
    expect(seen).toEqual([])
  })

  test('a destination the owner may not use is refused before any probe', async () => {
    const { seen, deps } = probes()
    const notYours = async () => {
      throw new AppError(404, 'runtime_not_found', 'Runtime not found')
    }

    for (const call of [moveDestination, movedWorkspace]) {
      const refused = await call(conversation, target, 'user-1', {
        ...deps,
        requireTarget: notYours,
      }).catch((error: unknown) => error)

      expect((refused as AppError).code).toBe('runtime_not_found')
    }
    expect(seen).toEqual([])
  })

  test('an authorized move asks about the folder and keeps it where it exists', async () => {
    const { seen, deps } = probes()

    expect(await movedWorkspace(conversation, target, 'user-1', { ...deps, ...allowed })).toEqual({
      ...workspace,
      runtimeId: target,
    })
    expect(seen).toEqual(['presence', 'folder'])
  })
})
