import { describe, expect, test } from 'bun:test'

import { callOtto, OTTO_ENDPOINT, OttoError } from './client'
import { identityOf } from './connections'
import { fakeOtto } from './otto.fixture'
import { postView } from './posts'

const KEY = 'otk_test_ana_0000000000'

describe('Otto client', () => {
  for (const sse of [false, true]) {
    test(`reads a tool answer sent as ${sse ? 'an event stream' : 'JSON'}`, async () => {
      const otto = fakeOtto({ sse })
      const who = identityOf(await callOtto(KEY, 'whoami', {}, { fetch: otto.fetch }))

      expect(who.accountId).toBe('acct-ana')
      expect(who.networks.map((n) => `${n.network}:${n.status}`)).toEqual([
        'x:active',
        'linkedin:expired',
        'threads:active',
      ])
      expect(who.pages).toEqual([{ id: '123456', name: 'Loja Exemplo' }])
      expect(who.scopes).toContain('publishing:execute')
    })
  }

  test('sends the key only in the header, to the one fixed address', async () => {
    const seen: { url: string; auth: string | null; body: string }[] = []
    const otto = fakeOtto()

    await callOtto(
      KEY,
      'list_drafts',
      { limit: 1 },
      {
        fetch: (url, init) => {
          seen.push({
            url,
            auth: new Headers(init.headers).get('authorization'),
            body: typeof init.body === 'string' ? init.body : '',
          })

          return otto.fetch(url, init)
        },
      },
    )
    expect(seen.every((call) => call.url === OTTO_ENDPOINT)).toBe(true)
    expect(seen.every((call) => call.auth === `Bearer ${KEY}`)).toBe(true)
    expect(seen.some((call) => call.body.includes(KEY))).toBe(false)
  })

  test('a refused key, a tool error and a dead server become plain codes', async () => {
    const otto = fakeOtto()

    await expect(
      callOtto('otk_wrong_key_000000000', 'whoami', {}, { fetch: otto.fetch }),
    ).rejects.toMatchObject({
      code: 'otto_key_invalid',
    })
    const refused = await callOtto(
      KEY,
      'edit_post',
      { postId: 'x', instruction: 'mais curto' },
      { fetch: otto.fetch },
    ).catch((error: unknown) => error)

    expect(refused).toBeInstanceOf(OttoError)
    expect((refused as OttoError).code).toBe('otto_refused')
    expect((refused as OttoError).detail).toBe('Post não encontrado')
    await expect(
      callOtto(
        KEY,
        'whoami',
        {},
        {
          fetch: async () => {
            throw new Error('offline')
          },
        },
      ),
    ).rejects.toMatchObject({ code: 'otto_unavailable' })
    await expect(
      callOtto(KEY, 'whoami', {}, { fetch: async () => new Response('x', { status: 429 }) }),
    ).rejects.toMatchObject({ code: 'otto_rate_limited' })
  })

  test('a post keeps only what the Bot and the app need', () => {
    expect(
      postView(
        {
          id: 'p1',
          network: 'x',
          kind: 'thread',
          status: 'draft',
          items: [{ text: 'a', mediaIds: [] }, { text: 'b' }],
          secret: 'no',
        },
        'https://otto.doti.gg/p/p1',
      ),
    ).toEqual({
      postId: 'p1',
      network: 'x',
      kind: 'thread',
      status: 'draft',
      title: null,
      items: ['a', 'b'],
      scheduledAt: null,
      scheduledAtLocal: null,
      updatedAt: null,
      ottoUrl: 'https://otto.doti.gg/p/p1',
    })
    expect(postView({ title: 'no id' })).toBeNull()
  })
})
