// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import type { AgentTrigger } from '../trigger-db'

let stored: AgentTrigger

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(stored),
      find: () => ({
        sort: () => ({
          toArray: () => Promise.resolve([stored]),
        }),
      }),
    }),
  }),
})

const { getTrigger, listTriggers } = await import('./read')

describe('getTrigger', () => {
  test('does not return the webhook secret, even to its owner', async () => {
    stored = {
      _id: new ObjectId(),
      userId: 'owner',
      name: 'alert',
      triggerType: 'webhook',
      webhookSecret: 'a'.repeat(64),
      messageTemplate: 'Look at {{payload}}',
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    }

    const read = await getTrigger(String(stored._id), 'owner')

    expect(read.canManage).toBe(true)
    expect(JSON.stringify(read)).not.toContain('a'.repeat(64))
    expect('webhookSecret' in read).toBe(false)
  })

  test('redacts precheck.url to origin in getTrigger and for non-managers in listTriggers', async () => {
    stored = {
      _id: new ObjectId(),
      userId: 'owner',
      name: 'cron-with-token',
      triggerType: 'cron',
      cronExpression: '*/5 * * * *',
      precheck: {
        kind: 'http',
        url: 'https://status.example.com/private/feed?token=top-secret-token',
      },
      messageTemplate: 'Check updates',
      enabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    }

    const single = await getTrigger(String(stored._id), 'owner')

    expect(single.canManage).toBe(true)
    expect(single.precheck).toEqual({ kind: 'http', origin: 'https://status.example.com' })
    expect(JSON.stringify(single)).not.toContain('top-secret-token')

    const ownerList = await listTriggers({ userId: 'owner' })

    expect(ownerList[0]?.canManage).toBe(true)
    expect(ownerList[0]?.precheck).toEqual({
      kind: 'http',
      url: 'https://status.example.com/private/feed?token=top-secret-token',
    })

    const viewerList = await listTriggers({ userId: 'teammate' })

    expect(viewerList[0]?.canManage).toBe(false)
    expect(viewerList[0]?.precheck).toEqual({ kind: 'http', origin: 'https://status.example.com' })
    expect(JSON.stringify(viewerList[0])).not.toContain('top-secret-token')
  })
})
