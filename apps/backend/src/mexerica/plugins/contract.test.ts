import { describe, expect, test } from 'bun:test'

import { publicDestination } from './public-view'

import type { Connection } from './contract'

const connection = (provider: Connection['target']['provider'], actions: Connection['actions']) =>
  ({
    id: 'c1',
    name: 'Checkout',
    target: { provider, project: 'p' },
    detail: 'd',
    grants: {},
    version: 'v',
    actions,
  }) satisfies Connection

describe('publicDestination steer announcement', () => {
  test('Cursor with follow-up announces steer', () => {
    expect(publicDestination(connection('cursor', ['followUp', 'stop'])).actions).toEqual([
      'followUp',
      'stop',
      'steer',
    ])
  })
  test('Cursor without follow-up and other services never announce steer', () => {
    expect(publicDestination(connection('cursor', [])).actions).toEqual([])
    expect(publicDestination(connection('capy', ['followUp', 'stop'])).actions).toEqual([
      'followUp',
      'stop',
    ])
  })
  test('Devin announces that a stopped task can go on', () => {
    expect(publicDestination(connection('devin', ['followUp', 'stop'])).actions).toEqual([
      'followUp',
      'stop',
      'resume',
    ])
  })
})
