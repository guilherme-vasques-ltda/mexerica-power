import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import { desktopRefusal } from './desktop-refusal'

test('a refused desktop upgrade carries only a known code through the error handler', async () => {
  const app = new Hono()

  app.onError(errorHandler)
  app.get('/', (c) => {
    const error = new AppError(409, 'agent_instance_failed', 'private path [mac_sharing_stopped]')
    const reason = desktopRefusal(error)

    if (reason) c.header('x-mexerica-desktop-refusal', reason)
    throw error
  })
  const response = await app.request('/', { headers: { upgrade: 'websocket' } })

  expect(response.status).toBe(409)
  expect(response.headers.get('x-mexerica-desktop-refusal')).toBe('mac_sharing_stopped')
})

test('only explicit host refusals with an exact permission marker qualify', () => {
  for (const code of [
    'mac_screen_recording_required',
    'mac_pilot_screen_recording_required',
    'mac_accessibility_required',
  ]) {
    expect(desktopRefusal(new AppError(409, 'agent_instance_failed', `private [${code}]`))).toBe(
      code,
    )
  }
  for (const failure of [
    new AppError(403, 'agent_instance_failed', 'private [mac_sharing_stopped]'),
    new AppError(409, 'conflict', 'private [mac_sharing_stopped]'),
    new AppError(409, 'agent_instance_failed', 'private [unknown]'),
    new AppError(409, 'agent_instance_failed', 'private [mac_sharing_stopped] trailing'),
    new Error('private [mac_sharing_stopped]'),
  ])
    expect(desktopRefusal(failure)).toBeUndefined()
})
