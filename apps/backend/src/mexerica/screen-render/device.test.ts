import { describe, expect, test } from 'bun:test'

import { refusal } from '@/lib/agent/devices/local-runtime/socket-capabilities'

import { drawOnDevice } from './device'

import type { DrawSocket } from './device'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { DeviceStreamTarget } from '@/lib/agent/devices/local-runtime/socket'

const place = { teamId: 't', userId: 'u', deviceId: 'd' }

/** A computer that answers `reply`, hangs up on null, or stays silent on undefined. */
function computer(reply: string | null | undefined) {
  const listeners = new Map<string, (event: { data?: unknown }) => void>()
  const sent: string[] = []
  const socket: DrawSocket = {
    addEventListener: (type, listener) => {
      listeners.set(type, listener)
    },
    send: (data) => {
      sent.push(data)
      if (reply === null) listeners.get('close')?.({})
      else if (reply !== undefined) listeners.get('message')?.({ data: reply })
    },
    close: () => {},
    connect: () => queueMicrotask(() => listeners.get('open')?.({})),
  }

  return { open: () => socket, sent }
}

const draw = (reply: string | null | undefined, waitMs = 1_000) =>
  drawOnDevice(place, 'screen', computer(reply).open, waitMs)

describe('one screen on a computer', () => {
  test('sends the message and reads the PNG and its warnings', async () => {
    const warnings = [{ tipo: 'emoji', trecho: 'oi' }]
    const result = await draw(
      JSON.stringify({ t: 'result', png: Buffer.from('png').toString('base64'), warnings }),
    )

    expect(result).toEqual({ png: Buffer.from('png'), warnings: warnings as never })
  })

  test('keeps the PNG when the app names a kind of warning this server does not know', async () => {
    const result = await draw(
      JSON.stringify({ t: 'result', png: 'cG5n', warnings: [{ tipo: 'novidade', trecho: 'oi' }] }),
    )

    expect(result).toHaveProperty('png')
  })

  test('reads a hang-up, silence, a refusal and nonsense as failures', async () => {
    expect(await draw(null)).toEqual({ error: 'offline' })
    expect(await draw(undefined, 5)).toEqual({ error: 'timeout' })
    expect(await draw('{"t":"result","error":"too_large"}')).toEqual({ error: 'too_large' })
    expect(await draw('{"t":"result","error":"busy"}')).toEqual({ error: 'failed' })
    expect(await draw('nonsense')).toEqual({ error: 'failed' })
  })

  test('an app from before the drawing is never asked', () => {
    const target = { purpose: 'render' } as DeviceStreamTarget

    expect(refusal({ agents: {} } as LocalRuntimeStatus, target)).toBe('capability_missing')
    expect(
      refusal({ agents: {}, screenRender: true } as LocalRuntimeStatus, target),
    ).toBeUndefined()
  })
})
