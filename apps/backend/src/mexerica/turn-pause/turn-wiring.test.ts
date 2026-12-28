import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { turnPauseStorage } from './active'
import { turnPausing } from './turn-wiring'

const args = (over: { clientCanDecide: boolean; unattended?: boolean }) => ({
  teamId: 't1',
  userId: 'u1',
  sessionId: 's1',
  turnKey: 'turn-1',
  channelIds: [],
  unattended: over.unattended ?? false,
  clientCanDecide: over.clientCanDecide,
  state: () => {
    throw new Error('the turn state is never read here')
  },
})
const handler = () => Promise.resolve('answered')

const { durable } = turnPauseStorage
const { enabled } = config.mexericaTurnPause

beforeEach(() => {
  turnPauseStorage.durable = () => true
  config.mexericaTurnPause.enabled = true
})
afterEach(() => {
  turnPauseStorage.durable = durable
  config.mexericaTurnPause.enabled = enabled
})

test('an app that did not announce the card keeps the old warning: nothing is wired', () => {
  const pausing = turnPausing(args({ clientCanDecide: false }))

  expect(pausing.permission(handler)).toBe(handler)
  pausing.dispose()
})

test('an unattended turn is never paused, whatever the app announced', () => {
  const pausing = turnPausing(args({ clientCanDecide: true, unattended: true }))

  expect(pausing.permission(handler)).toBe(handler)
})

test('the flag off wires nothing, even for an app that announced the card', () => {
  config.mexericaTurnPause.enabled = false
  const pausing = turnPausing(args({ clientCanDecide: true }))

  expect(pausing.permission(handler)).toBe(handler)
})

test('a server without a durable queue wires nothing either', () => {
  turnPauseStorage.durable = () => false
  const pausing = turnPausing(args({ clientCanDecide: true }))

  expect(pausing.permission(handler)).toBe(handler)
})

test('an app that announced the card on a watched turn is wired', () => {
  const pausing = turnPausing(args({ clientCanDecide: true }))

  expect(pausing.permission(handler)).not.toBe(handler)
  pausing.dispose()
})
