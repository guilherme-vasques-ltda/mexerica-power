import { describe, expect, test } from 'bun:test'

import { moveServices } from './services-read'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { ConnectionRead } from './services'
import type { SelectionRead, ServicesDeps } from './services-read'

const TARGET = 'local_dona-1_notebook-loja'
const conversation = {
  sessionId: 'pedidos-da-loja',
  teamId: 'loja',
  userId: 'dona-1',
  runtimeId: 'local_dona-1_computador-antigo',
}
const status = (patch: Partial<LocalRuntimeStatus> = {}): LocalRuntimeStatus => ({
  agents: {},
  localBrowser: true,
  localTerminal: true,
  localCua: true,
  ...patch,
})
const plugin = (patch: Partial<ConnectionRead> = {}): ConnectionRead => ({
  key: 'composio:agenda',
  name: 'Agenda da loja',
  source: 'plugin',
  live: true,
  classified: true,
  policy: { mode: 'all', effects: [], revision: 1 },
  mark: 'v1',
  ...patch,
})
const deps = (patch: Partial<ServicesDeps> = {}): ServicesDeps => ({
  enabled: () => true,
  source: async (sessionId) => ({
    sessionId,
    userId: 'dona-1',
    teamId: 'loja',
    createdAt: new Date(0),
  }),
  status: async () => status(),
  connections: async () => [plugin()],
  whatsapp: async () => false,
  personalSkills: async () => false,
  ...patch,
})
const selection = (patch: Partial<SelectionRead> = {}): SelectionRead => ({
  offered: async () => ({ exec: true, terminal: true }),
  otherConnections: async () => false,
  ...patch,
})
const read = async (
  patch: Partial<ServicesDeps> = {},
  target = TARGET,
  chosen = selection(),
  moving = conversation,
) => (await moveServices(moving, target, chosen, deps(patch)))!
const item = async (key: string, patch: Partial<ServicesDeps> = {}, target = TARGET) => {
  const found = (await read(patch, target)).items.find((entry) => entry.key === key)

  return found && [found.state, found.reason]
}
const agenda = (patch: Partial<ConnectionRead>, target = TARGET) =>
  item('composio:agenda', { connections: async () => [plugin(patch)] }, target)

test('what did not work on the current computer either is marked, and a loss is not', async () => {
  const marked = async (now: Partial<LocalRuntimeStatus> | null) => {
    const { items } = await read({
      status: async (_, deviceId) =>
        deviceId === 'notebook-loja' ? status({ localTerminal: false }) : now && status(now),
    })

    return items.find(({ key }) => key === 'terminal')
  }

  expect(await marked({ localTerminal: false })).toMatchObject({
    state: 'unavailable',
    already: true,
  })
  expect((await marked({}))?.already).toBeUndefined()
  expect((await marked(null))?.already).toBeUndefined()
})

describe('connections', () => {
  test('follow what the owner allowed', async () => {
    expect(await agenda({})).toEqual(['available', undefined])
    expect(await agenda({ policy: { mode: 'selected', effects: ['read'], revision: 2 } })).toEqual([
      'read_only',
      undefined,
    ])
    expect(await agenda({ policy: { mode: 'none', effects: [], revision: 3 } })).toEqual([
      'unavailable',
      'not_allowed',
    ])
    expect(await agenda({ live: false })).toEqual(['unavailable', 'reconnect'])
  })

  test('a choice of some actions runs none where the server cannot tell them apart', async () => {
    expect(
      await agenda({
        source: 'mcp',
        classified: false,
        policy: { mode: 'selected', effects: ['read'], revision: 1 },
      }),
    ).toEqual(['unavailable', 'not_allowed'])
  })

  test('Antigravity gets no official account, and a team server is not proven to fit', async () => {
    const antigravity = `${TARGET}_antigravity`

    expect(await agenda({ source: 'official', policy: undefined }, antigravity)).toEqual([
      'unavailable',
      'agent_type',
    ])
    expect(await agenda({ source: 'mcp', policy: null }, antigravity)).toEqual([
      'unverified',
      'tool_limit',
    ])
  })

  test('a list that could not be read is said, never left out', async () => {
    expect(
      await item('all', {
        connections: async () => {
          throw new Error('unread')
        },
      }),
    ).toEqual(['unverified', 'unread'])
  })
})

describe('the computer', () => {
  test('one that is off is never compatible', async () => {
    const { items } = await read({
      status: async () => null,
      whatsapp: async () => true,
      personalSkills: async () => true,
    })

    for (const entry of items.filter(({ kind }) => kind !== 'connection'))
      expect([entry.state, entry.reason]).toEqual(['unverified', 'offline'])
  })

  test('an older app, a switch turned off and a pause are told apart', async () => {
    expect(await item('browser', { status: async () => ({ agents: {} }) })).toEqual([
      'unverified',
      'not_reported',
    ])
    expect(await item('browser', { status: async () => status({ localBrowser: false }) })).toEqual([
      'unavailable',
      'turned_off',
    ])
    expect(await item('screen', { status: async () => status({ computerPaused: true }) })).toEqual([
      'unavailable',
      'paused',
    ])
  })

  test('one the conversation did not choose, or whose commands are off, offers nothing', async () => {
    const states = async (chosen: SelectionRead) =>
      (await read({}, TARGET, chosen)).items
        .filter(({ kind }) => kind === 'computer')
        .map(({ key, state, reason }) => [key, state, reason])

    expect(
      await states(selection({ offered: async () => ({ exec: false, terminal: false }) })),
    ).toEqual([
      ['browser', 'unavailable', 'not_selected'],
      ['terminal', 'unavailable', 'not_selected'],
      ['screen', 'unavailable', 'not_selected'],
    ])
    expect(
      await states(
        selection({
          offered: async () => {
            throw new Error('unread')
          },
        }),
      ),
    ).toEqual([
      ['browser', 'unverified', 'unread'],
      ['terminal', 'unverified', 'unread'],
      ['screen', 'unverified', 'unread'],
    ])
  })

  test('WhatsApp stays with the computer that holds its session', async () => {
    const linked = {
      whatsapp: async () => true,
      status: async () => status({ whatsappBridge: true }),
    }

    expect(await item('whatsapp', linked)).toEqual(['unverified', 'session_stays'])
    expect(await item('whatsapp', linked, 'local_dona-1_computador-antigo_codex')).toEqual([
      'available',
      undefined,
    ])
  })
})

test('a number that could not be read is in doubt, and a job below the Agent has none', async () => {
  const failing = {
    whatsapp: async () => {
      throw new Error('unread')
    },
    status: async () => status({ whatsappBridge: true }),
  }

  expect(await item('whatsapp', failing, 'local_dona-1_computador-antigo_codex')).toEqual([
    'unverified',
    'unread',
  ])
  const { items } = await read({ whatsapp: async () => true }, TARGET, selection(), {
    ...conversation,
    sessionId: 'trabalho-do-agente',
  })

  expect(items.some(({ key }) => key === 'whatsapp')).toBe(true)
  const below = await read(
    {
      whatsapp: async () => true,
      source: async () => ({
        sessionId: 'agente',
        userId: 'dona-1',
        teamId: 'loja',
        createdAt: new Date(0),
      }),
    },
    TARGET,
  )

  expect(below.items.some(({ key }) => key === 'whatsapp')).toBe(false)
})

test('accounts the list does not tell apart, and servers a turn may refuse, are said', async () => {
  const { items } = await read({}, TARGET, selection({ otherConnections: async () => true }))

  expect(items).toContainEqual({
    kind: 'connection',
    key: 'other',
    state: 'unverified',
    reason: 'not_listed',
  })
  expect(await agenda({ source: 'mcp', doubtful: true, policy: null })).toEqual([
    'unverified',
    'unread',
  ])
})

test('personal skills load only on Claude Code', async () => {
  const skills = { personalSkills: async () => true }

  expect(await item('personal', skills)).toEqual(['available', undefined])
  expect(await item('personal', skills, `${TARGET}_codex`)).toEqual(['unavailable', 'agent_type'])
})

describe('isolation', () => {
  test('a team outside the pilot reads nothing', async () => {
    let reads = 0
    const counted = async () => {
      reads += 1

      return null
    }

    expect(
      await moveServices(
        conversation,
        TARGET,
        selection(),
        deps({ enabled: () => false, source: counted, status: counted }),
      ),
    ).toBeUndefined()
    expect(reads).toBe(0)
  })

  test("another team's or person's source lists no connection", async () => {
    for (const other of [{ teamId: 'agencia' }, { userId: 'socio-2' }]) {
      const { items } = await read({
        source: async (sessionId) => ({
          sessionId,
          userId: 'dona-1',
          teamId: 'loja',
          createdAt: new Date(0),
          ...other,
        }),
      })

      expect(items.filter(({ kind }) => kind === 'connection')).toEqual([
        { kind: 'connection', key: 'all', state: 'unverified', reason: 'unread' },
        { kind: 'connection', key: 'other', state: 'unverified', reason: 'not_listed' },
      ])
    }
  })

  test('the revision changes with the account, the permission and the computer', async () => {
    const revision = async (patch: Partial<ConnectionRead>, target = TARGET) =>
      (await read({ connections: async () => [plugin(patch)] }, target)).revision
    const first = await revision({})

    expect(await revision({})).toBe(first)
    expect(await revision({ mark: 'v2' })).not.toBe(first)
    expect(await revision({ policy: { mode: 'all', effects: [], revision: 2 } })).not.toBe(first)
    expect(await revision({}, 'local_dona-1_outro')).not.toBe(first)
  })
})
