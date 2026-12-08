import { describe, expect, test } from 'bun:test'

import { contactPictures, PICTURE_TTL_MS, pictureOf } from './contact-pictures'

import type { WhatsappNumber } from './numbers'

const linked = { botId: 'bot', generation: 2, state: 'connected' } as WhatsappNumber

function setup(over: { state?: WhatsappNumber['state']; answer?: () => Promise<unknown> } = {}) {
  let clock = 0
  const asked: string[] = []
  const chats = new Map([['c1', '5511988887777@s.whatsapp.net']])
  const read = contactPictures({
    numbers: { get: async () => ({ ...linked, state: over.state ?? 'connected' }) },
    chatOf: async (_bot, contactId) => chats.get(contactId) ?? null,
    fetch: async (number, chat) => {
      asked.push(`${number.generation} ${chat}`)

      return (over.answer ?? (async () => ({ image: 'AQID' })))()
    },
    now: () => clock,
  })

  return {
    read,
    asked,
    chats,
    tick: (ms: number) => {
      clock += ms
    },
  }
}

describe('contact pictures', () => {
  test('asked once for a while, again after it, and never for a contact the owner cannot see', async () => {
    const { read, asked, chats, tick } = setup()

    expect(await Promise.all([read('bot', 'c1'), read('bot', 'c1')])).toEqual(['AQID', 'AQID'])
    tick(PICTURE_TTL_MS - 1)
    expect(await read('bot', 'c1')).toBe('AQID')
    expect(asked).toEqual(['2 5511988887777@s.whatsapp.net'])
    tick(1)
    await read('bot', 'c1')
    expect(asked).toHaveLength(2)
    chats.delete('c1')
    expect(await read('bot', 'c1')).toBeUndefined()
    expect(await read('bot', 'c2')).toBeUndefined()
    expect(asked).toHaveLength(2)
  })

  test('no picture, a hidden one or a failure is none; a number not connected is never asked', async () => {
    expect(await setup({ answer: async () => ({ image: null }) }).read('bot', 'c1')).toBeNull()
    expect(
      await setup({ answer: () => Promise.reject(new Error('bridge away')) }).read('bot', 'c1'),
    ).toBeNull()
    const off = setup({ state: 'reconnecting' })

    expect(await off.read('bot', 'c1')).toBeNull()
    expect(off.asked).toEqual([])
    expect(pictureOf({ image: 'https://pps.whatsapp.net/x' })).toBeNull()
    expect(pictureOf({ image: 'A'.repeat(400_001) })).toBeNull()
    expect(pictureOf(null)).toBeNull()
  })
})
