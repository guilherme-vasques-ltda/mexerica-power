import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { noticeApnsPayload, noticeFcmMessage } from '../notice-push'

import { phoneNotice } from './notice-views'

import type { CalendlyNotice } from './store'

const source: CalendlyNotice = {
  _id: new ObjectId(),
  teamId: 'team',
  userId: 'person',
  accountId: 'calendar',
  kind: 'rescheduled',
  guest: 'Example',
  eventName: 'Meeting',
  start: '2026-12-20T09:00:00-03:00',
  previousStart: '2026-12-19T21:00:00-03:00',
  inviteeHash: '',
  timezone: 'America/Sao_Paulo',
  seen: false,
  createdAt: new Date(0),
  expiresAt: new Date(0),
}

describe('Calendly clock notice compatibility', () => {
  test('older apps still receive the original alert; new apps also receive unchanged instants', () => {
    const notice = phoneNotice(source)
    const alert = notice.alert('pt-BR')
    const extra = notice.clock?.('pt-BR')

    expect(extra).not.toContain('Example')
    expect(extra).not.toContain('Meeting')
    expect(alert.body.endsWith(JSON.parse(extra ?? '{}').time)).toBe(true)
    expect(JSON.parse(extra ?? '{}')).toEqual({
      start: '2026-12-20T12:00:00.000Z',
      before: '2026-12-20T00:00:00.000Z',
      zone: 'America/Sao_Paulo',
      language: 'pt-BR',
      time: alert.body.replace('Example · Meeting · ', ''),
    })
    const ios = noticeApnsPayload('person', 'team', alert, extra)
    const android = noticeFcmMessage('fixture', 'person', notice, alert, extra)

    expect(ios.aps.alert).toEqual(alert)
    expect(ios.aps['mutable-content']).toBe(1)
    expect(android.message.data.body).toBe(alert.body)
    expect(android.message.data.title).toBe(alert.title)
    expect(android.message.data.mexericaClock).toBe(ios.mexericaClock)
  })

  test('absent, malformed or oversized clock data never replaces the original alert', () => {
    const notice = phoneNotice(source)
    const alert = notice.alert(null)

    expect(noticeApnsPayload('person', 'team', alert)).not.toHaveProperty('mexericaClock')
    expect(noticeFcmMessage('fixture', 'person', notice, alert).message.data).not.toHaveProperty(
      'mexericaClock',
    )
    expect(phoneNotice({ ...source, previousStart: 'invalid' }).clock?.(null)).toBeUndefined()
    expect(phoneNotice({ ...source, timezone: 'é'.repeat(400) }).clock?.(null)).toBeUndefined()
  })
})
