// Images in Settings, on a Bot and on the chat card, rendered for each answer with made-up data.
import assert from 'node:assert/strict'

import { afterEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'

const stored = new Map([['nuphos.locale', 'en']])
const asked: Record<string, unknown>[] = []
let decided: object = {}
const page = new Window()

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: Object.assign(page, {
    api: new Proxy(
      {
        apiUrlSync: () => 'https://images.example.test',
        mexericaImages: (op: Record<string, unknown>) => {
          asked.push(op)

          return op.kind === 'confirm' || op.kind === 'cancel'
            ? Promise.resolve(decided)
            : new Promise(() => {})
        },
      },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  document: page.document,
  HTMLElement: page.HTMLElement,
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { imageOrderKey, imagesKey, imageStateKey } = await import('./use-images')
const { ImageSettingsSection } = await import('./ImageSettingsSection')
const { BotImagesSection } = await import('./BotImagesSection')
const { ImageOrderToolPart } = await import('./ImageOrderCard')

const USER = 'user-1'
const TEAM = 'team-1'
const BOT = 'bot-1'
const ID = '3f2b8c1e-5a4d-4e6f-8a7b-1c2d3e4f5a6b'
const offer = { model: 'FLUX.1 [schnell]', perDay: 10 }
const key = { provider: 'fal', last4: 'k9q2', status: 'ok', checkedAt: '' }
const waiting = {
  id: ID,
  botId: BOT,
  teamId: TEAM,
  prompt: 'A lighthouse at dusk',
  size: 'square',
  width: 1024,
  height: 1024,
  maxCostUsd: 0.006,
  digest: 'terms-shown',
  state: 'waiting',
  mayHaveCharged: false,
}

const asUser = (child: ReturnType<typeof createElement>) =>
  createElement(CurrentUserContext.Provider, { value: { id: USER } as never }, child)

function settle(state: object | undefined, offered: object | null = offer) {
  queryClient.setQueryData([...imagesKey(USER), 'offer'], offered)
  if (state) queryClient.setQueryData(imageStateKey(USER), state)
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), [
    { sessionId: BOT, title: 'Support Bot', avatar: 'a', isOwner: true },
    { sessionId: 'other', title: 'Not mine', avatar: 'a', isOwner: false },
  ])
}

function settings(state: object, offered: object | null = offer) {
  settle(state, offered)

  return renderToStaticMarkup(createElement(ImageSettingsSection, { userId: USER, teamId: TEAM }))
}

function ofBot(state: object, owned = true) {
  settle(state)

  return renderToStaticMarkup(asUser(createElement(BotImagesSection, { bot: BOT, owned })))
}

const part = {
  toolName: 'mexerica_image_order',
  input: { mexericaImageOrder: { orderId: ID } },
}

function card(change: object | null, offered: object | null = offer) {
  settle(undefined, offered)
  queryClient.setQueryData(imageOrderKey(USER, ID), change && { ...waiting, ...change })

  return renderToStaticMarkup(asUser(createElement(ImageOrderToolPart, { part })))
}

afterEach(() => {
  queryClient.clear()
  asked.length = 0
})

describe('the settings', () => {
  test('a server without the offer shows nothing', () => {
    assert.equal(settings({ key, bots: [] }, null), '')
  })

  test('saving a key lets no Bot in, and only my Bots are listed', () => {
    const html = settings({ key, bots: [] })

    assert.match(html, /aria-pressed="false"[^>]*>Support Bot/)
    assert.doesNotMatch(html, /aria-pressed="true"|Not mine/)
    assert.match(html, /k9q2/)
    assert.match(html, /up to 10 images per day/)
    assert.match(settings({ key, bots: [BOT] }), /aria-pressed="true"[^>]*>Support Bot/)
  })

  test('with no key there is no Bot to let in', () => {
    assert.doesNotMatch(settings({ key: null, bots: [] }), /Which Agents can use it/)
  })
})

describe("a Bot's own settings", () => {
  const control = /aria-checked="(true|false)" aria-label="[^"]+"( disabled="")?/

  test('a Bot is let in only with a working key, and can always be taken out', () => {
    assert.equal(control.exec(ofBot({ key, bots: [BOT] }))?.[1], 'true')
    assert.equal(control.exec(ofBot({ key: null, bots: [] }))?.[2], ' disabled=""')
    assert.equal(control.exec(ofBot({ key: null, bots: [BOT] }))?.[2], undefined)
  })

  test("another person's Bot shows nothing", () => {
    assert.equal(ofBot({ key, bots: [BOT] }, false), '')
  })
})

describe('the card', () => {
  test('shows the exact text, size, model and most it costs, and where the text goes', () => {
    const html = card({})

    assert.match(html, /data-motion="asking"/)
    assert.doesNotMatch(html, /<details/)

    for (const said of [
      'A lighthouse at dusk',
      '1024 × 1024',
      'FLUX.1 \\[schnell\\]',
      '\\$0.006',
      'this text goes to fal.ai',
      'public by default',
      'Create image',
    ])
      assert.match(html, new RegExp(said))
  })

  test('in progress it can be canceled, with no promise of a refund and no second yes', () => {
    const html = card({ state: 'running', mayHaveCharged: true })

    assert.match(html, /data-motion="generating"/)
    assert.match(html, /<details/)
    assert.match(html, /mx-orchard/)
    assert.match(html, /aspect-ratio:1024 \/ 1024/)
    assert.match(html, /does not guarantee a refund/)
    assert.match(html, />Cancel</)
    assert.doesNotMatch(html, />Create image</)
  })

  test('in doubt it says so, and offers nothing that would send it again', () => {
    const html = card({ state: 'uncertain', mayHaveCharged: true })

    assert.match(html, /may have created the image and charged you/)
    assert.doesNotMatch(html, /<button/)
  })

  test('a failure is said in words, with whether it may have been charged', () => {
    assert.match(
      card({ state: 'failed', problem: 'blocked', mayHaveCharged: true }),
      /safety check held this image back.*may have charged you/,
    )
    assert.match(card({ state: 'failed', problem: 'unreachable' }), /Nothing was charged/)
    assert.match(
      card({ state: 'failed', problem: 'refused' }),
      /Check your credit.*Nothing was charged/,
    )
    const unknown = card({ state: 'failed', problem: 'raw_new_code' })

    assert.match(unknown, /Something went wrong/)
    assert.doesNotMatch(unknown, /raw_new_code/)
  })

  test('when verification is unavailable it does not claim the image was never created', () => {
    const html = card({ state: 'failed', problem: 'bad_file', mayHaveCharged: true })

    assert.match(html, /Image not delivered/)
    assert.match(html, /could not be used as an image.*may have charged you/)
    assert.doesNotMatch(html, /<img|>Download<|was not created/)
  })

  test('canceled, replaced or expired before a yes, nothing was sent', () => {
    for (const change of [
      { state: 'canceled' },
      { state: 'canceled', problem: 'replaced' },
      { state: 'expired' },
    ]) {
      const html = card(change)

      assert.match(html, /Nothing was sent/)
      assert.doesNotMatch(html, /<button/)
    }
    assert.match(card({ state: 'canceled', mayHaveCharged: true }), /does not guarantee a refund/)
  })

  test('ready, it offers the file kept in the Bot’s files', () => {
    const file = { id: 'f1', name: 'a.jpg', type: 'image/jpeg' }
    const html = card({ state: 'ready', mayHaveCharged: true, file })

    assert.match(html, /data-motion="ready"/)
    assert.match(html, /Kept in the Agent’s files/)
    assert.doesNotMatch(html, /fal\.media/)
  })

  test('a server without images, or a request not mine, shows nothing', () => {
    assert.equal(card({}, null), '')
    assert.equal(card(null), '')
  })

  test('a yes sends the terms that were shown, and the answer takes the card’s place', async () => {
    settle(undefined)
    queryClient.setQueryData(imageOrderKey(USER, ID), waiting)
    decided = { ...waiting, state: 'running', mayHaveCharged: true }
    const place = page.document.createElement('div')
    const root = createRoot(place as never)

    await act(async () => root.render(asUser(createElement(ImageOrderToolPart, { part }))))
    const yes = [...place.querySelectorAll('button')].find(
      (button) => button.textContent === 'Create image',
    )

    page.document.body.append(place)
    await act(async () => {
      yes?.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    assert.deepEqual(
      asked.filter(({ kind }) => kind === 'confirm'),
      [{ kind: 'confirm', orderId: ID, digest: 'terms-shown' }],
    )
    assert.match(place.textContent, /Creating the image/)
    await act(async () => root.unmount())
  })
})
