import { describe, expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import {
  BOX_TOOL_ACTIONS,
  DESTRUCTIVE_BOX_ACTIONS,
  declaredActions,
  driverActionOf,
  isDestructiveBoxAction,
} from './actions'
import { boxActionQuestion } from './approval-copy'
import { INSTABOX_PROVIDER, announcedBoxProviders } from './providers'
import { boxDriverRegistry } from './registry'
import { fakeBoxDriver } from './testing'

describe('Box actions', () => {
  test('delete, delete_snapshot and restore are the ones that cannot be undone', () => {
    expect([...DESTRUCTIVE_BOX_ACTIONS]).toEqual(['delete', 'delete_snapshot', 'restore'])
    expect(BOX_TOOL_ACTIONS.filter(isDestructiveBoxAction)).toEqual([...DESTRUCTIVE_BOX_ACTIONS])
    expect(isDestructiveBoxAction('stop')).toBe(false)
  })

  test('stop and start are the driver’s pause and resume; delete is every driver’s', () => {
    expect(driverActionOf('stop')).toBe('pause')
    expect(driverActionOf('start')).toBe('resume')
    expect(driverActionOf('delete')).toBeUndefined()
    expect(driverActionOf('expose_port')).toBe('expose_port')
  })

  test('a driver declares an action by having its method', () => {
    const driver = {
      ...fakeBoxDriver('x', { pausable: false }).driver,
      listSnapshots: async () => [],
      exposePort: async () => ({ url: 'u' }),
    }

    expect(declaredActions(driver)).toEqual(['list_snapshots', 'expose_port'])
  })

  test('the approval card asks in every language, naming the Box and the snapshot', () => {
    for (const action of ['delete_snapshot', 'restore'] as const)
      for (const language of SUPPORTED_LANGUAGES) {
        const question = boxActionQuestion(action, language, { box: 'BOX', snapshot: 'SNAP' })

        expect(question).toContain('BOX')
        expect(question).toContain('SNAP')
        expect(question).not.toContain('{')
      }
    expect(boxActionQuestion('delete', 'en', { box: 'b', snapshot: '' })).toBeUndefined()
  })
})

describe('announced providers', () => {
  test('instabox only where Boxes can be made, then each driver with what it declares', () => {
    const registry = boxDriverRegistry([fakeBoxDriver('fake', { ephemeral: true }).driver])

    expect(announcedBoxProviders(false, registry)).toEqual([
      { id: 'fake', actions: ['pause', 'resume'], ephemeral: true, macos: false, desktop: false },
    ])
    expect(announcedBoxProviders(true, registry)[0]).toEqual(INSTABOX_PROVIDER)
  })

  test('instabox goes on the wire as the desktop reads it (desktop mexerica/box-providers.test.ts)', () => {
    expect(JSON.parse(JSON.stringify(INSTABOX_PROVIDER))).toEqual({
      id: 'instabox',
      actions: [
        'pause',
        'resume',
        'snapshot',
        'list_snapshots',
        'delete_snapshot',
        'restore',
        'resize',
      ],
      ephemeral: false,
      macos: false,
      desktop: true,
    })
  })

  test('a server without additional drivers announces only instabox where available', () => {
    const empty = boxDriverRegistry([])

    expect(announcedBoxProviders(true, empty)).toEqual([INSTABOX_PROVIDER])
    expect(announcedBoxProviders(false, empty)).toEqual([])
  })
})
