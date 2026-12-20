import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AppError } from '@/lib/errors'
import { createMessageQueueRoutes } from '@/mexerica/message-queue-routes'

import { newComputerWaitsAllowed } from './maintenance'
import { createComputerWaitRoutes } from './routes'

describe('computer wait maintenance', () => {
  test('rejects an absent marker, a regular file and a symlink', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mexerica-wait-'))
    const marker = join(dir, 'marker')
    const link = join(dir, 'link')

    try {
      expect(newComputerWaitsAllowed(marker)).toBe(false)
      writeFileSync(marker, '')
      expect(newComputerWaitsAllowed(marker)).toBe(false)
      symlinkSync(dir, link)
      expect(newComputerWaitsAllowed(link)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('blocks both admission routes before reading input, and rechecks without restart', async () => {
    let allowed = false
    const app = createComputerWaitRoutes(() => allowed)

    app.onError((error, c) => {
      if (!(error instanceof AppError)) throw error

      return c.json({ code: error.code }, error.status)
    })

    for (const route of [
      '/conversations/test/computer-waits',
      '/conversations/test/queue/test/computer-wait',
    ]) {
      const request = () => app.request(route, { method: 'POST', body: '{' })
      const paused = await request()

      expect(paused.status).toBe(503)
      expect(await paused.json()).toEqual({ code: 'computer_wait_paused' })
      allowed = true
      expect((await request()).status).toBe(400)
      allowed = false
      expect((await request()).status).toBe(503)
    }
  })

  test('advertises only cancellation and recovery for waits when the operator has not opened them', async () => {
    const app = createMessageQueueRoutes(() => ({ queueFirst: true, reorder: true }))
    const response = await app.request('/mexerica-queue/capabilities')

    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toMatchObject({
      queueFirst: true,
      queueReorder: true,
      computerWait: {
        firstMessage: false,
        promote: false,
        offer: false,
        cancel: true,
        prepareDraft: true,
      },
    })
  })
})
