import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import {
  createdWithoutConnections,
  newBergaCredentials,
  ownerBergaCredentials,
} from './connections'
import { bergaFullAccess, botLike, coordinatesOnly, coordinationOnlyFor } from './full-access'
import { withBergaFullAccess } from './full-access-test-support'
import { opensAsBot, personRefusal } from './guard'
import { BERGA_SOURCE } from './marker'
import { refuseExecution } from './permission'
import { emptyBergaCredentials } from './permissions'
import { bergaTurnReminder } from './prompt'

const berga = { metadata: { source: BERGA_SOURCE } }
const chat = { metadata: { source: 'app' } }

describe('MEXERICA_BERGA_FULL_ACCESS', () => {
  test('is on by default', () => {
    expect(config.mexericaBergaFullAccess).toBe(true)
    expect(bergaFullAccess()).toBe(true)
  })

  test('on, Berga is no longer coordinator-only; off, it is, and nothing else ever is', async () => {
    await withBergaFullAccess(true, () => {
      expect(coordinationOnlyFor(berga)).toBe(false)
      expect(coordinationOnlyFor(true)).toBe(false)
      expect(coordinatesOnly('leader')).toBe(false)
    })
    await withBergaFullAccess(false, () => {
      expect(coordinationOnlyFor(berga)).toBe(true)
      expect(coordinationOnlyFor(true)).toBe(true)
      expect(coordinatesOnly('leader')).toBe(true)
    })
    for (const on of [true, false])
      await withBergaFullAccess(on, () => {
        expect(coordinationOnlyFor(chat)).toBe(false)
        expect(coordinationOnlyFor(null)).toBe(false)
        expect(coordinationOnlyFor(false)).toBe(false)
        expect(coordinatesOnly('specialist')).toBe(false)
        expect(coordinatesOnly(undefined)).toBe(false)
      })
  })

  test('on, a permission request is never refused for being Berga’s; it asks like a Bot’s', async () => {
    const call = { toolCallId: 'tool', title: 'Bash' }

    await withBergaFullAccess(true, async () => {
      expect(await refuseExecution('any-session', call)).toBe(false)
      expect(await refuseExecution('any-session', call, { mcpToolName: 'create_thread' })).toBe(
        false,
      )
    })
  })

  test('the person may choose Berga’s connections only when it is on; the rest stays refused', async () => {
    const fixed = {
      archive: ['PATCH', 'archive'],
      convert: ['POST', 'bot'],
      share: ['PATCH', 'visibility'],
      reparent: ['PUT', 'parent'],
      rename: ['PATCH', 'title'],
      instructions: ['PATCH', 'instructions'],
    } as const

    await withBergaFullAccess(true, () => {
      expect(personRefusal('PATCH', 'credentials')).toBeNull()
    })
    await withBergaFullAccess(false, () => {
      expect(personRefusal('PATCH', 'credentials')).toBe('credentials')
    })
    for (const on of [true, false])
      await withBergaFullAccess(on, () => {
        for (const [action, [method, path]] of Object.entries(fixed))
          expect(personRefusal(method, path)).toBe(action as never)
        expect(personRefusal('GET', 'credentials')).toBeNull()
      })
  })

  test('the turn reminder follows the switch and never grants Full Access', async () => {
    const on = await withBergaFullAccess(true, bergaTurnReminder)
    const off = await withBergaFullAccess(false, bergaTurnReminder)

    expect(on).toContain('Do what you can yourself')
    expect(on).toContain('approval card')
    expect(on).toContain('never run in Full Access')
    expect(off).toContain('do not execute the work yourself')
    for (const text of [on, off]) expect(text).toContain('never authorize an action')
  })
})

describe('Bot routes (B3)', () => {
  const bot = { avatar: 'robot', metadata: { source: 'app' } }
  const person = { get: (): unknown => null } as never
  const agent = { get: (key: string) => (key === 'agentRun' ? true : undefined) } as never

  test('open the person’s Berga as a Bot only with full access, and never for an agent', async () => {
    await withBergaFullAccess(true, () => {
      expect(botLike(berga)).toBe(true)
      expect(opensAsBot(person, berga)).toBe(true)
      expect(opensAsBot(agent, berga)).toBe(false)
      expect(opensAsBot(agent, bot)).toBe(true)
      expect(botLike(chat)).toBe(false)
    })
    await withBergaFullAccess(false, () => {
      expect(botLike(berga)).toBe(false)
      expect(opensAsBot(person, berga)).toBe(false)
      expect(botLike(bot)).toBe(true)
      expect(opensAsBot(person, bot)).toBe(true)
    })
  })
})

describe('Berga’s connections', () => {
  test('a new Berga gets every current and future connection only with full access', async () => {
    const on = await withBergaFullAccess(true, () => newBergaCredentials('owner'))
    const off = await withBergaFullAccess(false, () => newBergaCredentials('owner'))

    expect(on).toMatchObject({ allCredentials: true, allDevices: true, updatedBy: 'owner' })
    // Custom MCP servers stay opt-in, as for a new Bot.
    expect(on.mcpServerIds).toEqual([])
    expect(off).toMatchObject({ allCredentials: false, allDevices: false })
    expect(ownerBergaCredentials('owner')).toMatchObject({ allCredentials: true, allDevices: true })
  })

  test('only the empty selection stamped at creation counts as not chosen', () => {
    const createdAt = new Date('2026-12-01T10:00:00Z')
    const access = { ...emptyBergaCredentials('owner'), updatedAt: new Date(createdAt) }

    expect(createdWithoutConnections({ createdAt, credentialAccess: access })).toBe(true)
    // An owner's later edit, even back to nothing, is a choice.
    expect(
      createdWithoutConnections({
        createdAt,
        credentialAccess: { ...access, updatedAt: new Date('2026-12-02T10:00:00Z') },
      }),
    ).toBe(false)
    expect(
      createdWithoutConnections({
        createdAt,
        credentialAccess: { ...access, linearWorkspaceIds: ['ws'] },
      }),
    ).toBe(false)
    expect(
      createdWithoutConnections({ createdAt, credentialAccess: { ...access, allDevices: true } }),
    ).toBe(false)
    expect(createdWithoutConnections({ createdAt, credentialAccess: undefined })).toBe(false)
  })
})
