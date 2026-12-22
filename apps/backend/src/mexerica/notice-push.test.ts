import { describe, expect, test } from 'bun:test'

import { createNoticePush } from './notice-push'

import type { NoticeKind } from '@/mexerica/silence/ring'

const notice = (about: NoticeKind) => ({
  kind: 'mexerica-test',
  about,
  teamId: 'team-1',
  key: `key:${about}`,
  alert: () => ({ title: 'T', body: 'B' }),
})

function phones(silenced: () => boolean) {
  const sent: string[] = []
  const push = createNoticePush({
    credentials: () => ({}) as never,
    send: async (_credentials, request) => {
      sent.push(request.deviceToken)

      return { status: 200 }
    },
    devices: {
      listForUser: async () => [
        { platform: 'ios', token: 'iphone', environment: 'production' },
        { platform: 'android', token: 'android', projectId: 'p1' },
      ],
    } as never,
    now: () => 0,
    fcmProject: () => 'p1',
    sendFcm: async (_project, message) => {
      sent.push((message as { message: { token: string } }).message.token)

      return { status: 200, deadToken: false }
    },
    mayRing: async (_userId, kind) => !silenced() || kind === 'security',
  })

  return { sent, push }
}

describe('phone notices while the person silenced them', () => {
  test('one is held on iPhone and Android, and security still rings', async () => {
    const { sent, push } = phones(() => true)

    await push('user-1', notice('review'))
    expect(sent).toEqual([])
    await push('user-1', notice('security'))
    expect(new Set(sent)).toEqual(new Set(['android', 'iphone']))
  })

  test('a held one does not count as sent, so the next one rings after the silence', async () => {
    let silenced = true
    const { sent, push } = phones(() => silenced)

    await push('user-1', notice('review'))
    silenced = false
    await push('user-1', notice('review'))
    expect(new Set(sent)).toEqual(new Set(['android', 'iphone']))
  })
})
