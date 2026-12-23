// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { Profiler, act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { publishRuntimeStates } from '../../lib/agentRuntimeStates'

let reduceMotion = false
const motion = await import('framer-motion')

mock.module('framer-motion', () => ({ ...motion, useReducedMotion: () => reduceMotion }))
const { AgentAvatar } = await import('./AgentAvatar')

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

async function render(props: Partial<Parameters<typeof AgentAvatar>[0]>) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(createElement(AgentAvatar, { agentId: 'bot-1', avatar: '07-ada', ...props })),
  )
  const html = container.innerHTML

  await act(() => root.unmount())

  return html
}

test("a Bot's character sits on a full-size disc in its tint, under the runtime badge", async () => {
  const html = await render({ avatarBackground: 'sky', size: 16 })
  const disc = html.indexOf('data-avatar-background="sky"')

  assert.ok(disc > 0, html)
  // A theme token, never a color written into the component.
  assert.match(html, /background: rgb\(var\(--color-avatar-sky\)\)/)
  assert.match(html.slice(disc), /^[^>]*width: 16px; height: 16px/)
  // Drawn first: the character and the badge paint over it.
  assert.ok(disc < html.indexOf('<img'), html)
})

// The Mexerica design: the 3D character stands on its own until someone picks a tint.
test('unset, None or a tint this build does not know draws no disc behind the character', async () => {
  for (const avatarBackground of [undefined, '', 'none', 'teal']) {
    const html = await render({ avatarBackground })

    assert.doesNotMatch(html, /data-avatar-background/, String(avatarBackground))
    assert.match(html, /<img[^>]*src="\/mexerica\/mexeriquinhas\//, String(avatarBackground))
  }
  assert.match(
    await render({ avatarBackground: 'peach' }),
    /data-avatar-background="peach"[^>]*background: rgb\(var\(--color-avatar-peach\)\)/,
  )
})

test('an uploaded photo is drawn as itself, with no background', async () => {
  const html = await render({
    avatar: 'https://lh3.googleusercontent.com/a/photo',
    avatarBackground: 'sky',
  })

  assert.doesNotMatch(html, /data-avatar-background/)
  assert.match(html, /<img[^>]*src="https:\/\/lh3\.googleusercontent\.com\/a\/photo"/)
  assert.doesNotMatch(html, /mexeriquinhas/)
})

/** The art and frame of the Mexeriquinha drawn, as `art/size/frame`. */
function drawn(html: string) {
  return /src="\/mexerica\/mexeriquinhas\/([^"]+)\.webp"/.exec(html)?.[1]
}

test("a Bot's face is the Mexeriquinha of its role, at the file size its box needs", async () => {
  assert.equal(drawn(await render({ avatar: 'codaba', size: 28 })), 'developer/64/livre-1')
  assert.equal(drawn(await render({ avatar: 'codaba', size: 56 })), 'developer/128/livre-1')
  assert.equal(drawn(await render({ avatar: 'base', size: 96 })), 'base/256/livre-1')
  // An old character, or a name this build does not know, wears the default its id selects.
  for (const avatar of ['07-ada', 'nao-existe'])
    assert.equal(drawn(await render({ agentId: 'abc', avatar })), 'chiperica/64/livre-1')
  assert.equal(drawn(await render({ sidebar: true })), 'marketing/128/livre-1')
})

test('without a face, only the runtime icon shows', async () => {
  const html = await render({ face: false, provider: 'claude' })

  assert.doesNotMatch(html, /mexeriquinhas|data-avatar-background/)
  assert.match(html, /<svg|<img/)
})

test('the face shows the frame of its state; next to a sent message it is free', async () => {
  publishRuntimeStates([['failing-bot', { state: 'active', phase: 'failed' }]])
  publishRuntimeStates([
    [
      'asking-bot',
      { state: 'active', requests: [{ waitId: 'w', kind: 'question', createdAt: 1 }] },
    ],
  ])
  publishRuntimeStates([['sleeping-bot', { state: 'dormant' }]])
  assert.equal(
    drawn(await render({ agentId: 'failing-bot', avatar: 'codaba' })),
    'developer/64/erro',
  )
  assert.equal(
    drawn(await render({ agentId: 'asking-bot', avatar: 'codaba' })),
    'developer/64/precisa-resposta',
  )
  assert.equal(
    drawn(await render({ agentId: 'sleeping-bot', avatar: 'codaba' })),
    'developer/64/dormindo-1',
  )
  assert.equal(
    drawn(await render({ agentId: 'failing-bot', avatar: 'codaba', still: true })),
    'developer/64/livre-1',
  )
  // A Bot whose sub-agent works is at work.
  assert.equal(
    drawn(await render({ agentId: 'sleeping-bot', avatar: 'codaba', looping: true })),
    'developer/64/trabalhando-1',
  )
})

afterEach(() => {
  reduceMotion = false
  jest.useRealTimers()
})

/** The frames a face shows while the clock runs `ms`. */
async function framesOver(props: Partial<Parameters<typeof AgentAvatar>[0]>, ms: number) {
  jest.useFakeTimers()
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const seen = new Set<string | undefined>()
  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(() => Promise.resolve())
  }

  await act(() =>
    root.render(createElement(AgentAvatar, { agentId: 'bot-1', avatar: 'codaba', ...props })),
  )
  await settle()
  for (let at = 0; at <= ms; at += 50) {
    seen.add(drawn(container.innerHTML))
    await act(() => {
      jest.advanceTimersByTime(50)
    })
    await settle()
  }
  await act(() => root.unmount())

  return [...seen].sort()
}

test('the Bots list and a typing row move; elsewhere the face holds still', async () => {
  publishRuntimeStates([['working-bot', { state: 'active' }]])
  const working = { agentId: 'working-bot' }

  assert.deepEqual(await framesOver({ ...working, sidebar: true }, 1500), [
    'developer/128/trabalhando-1',
    'developer/128/trabalhando-2',
  ])
  assert.deepEqual(await framesOver({ ...working, looping: true, size: 28 }, 1500), [
    'developer/64/trabalhando-1',
    'developer/64/trabalhando-2',
  ])
  assert.deepEqual(await framesOver({ ...working, size: 28 }, 1500), ['developer/64/trabalhando-1'])
})

test('with reduce motion on, the frame does not change as time passes', async () => {
  reduceMotion = true
  publishRuntimeStates([['working-bot', { state: 'active' }]])
  assert.deepEqual(
    await framesOver({ agentId: 'working-bot', sidebar: true, looping: true }, 3000),
    ['developer/128/trabalhando-1'],
  )
})

/** The runtime badge's width on a face of this size. */
async function badge(size: number) {
  const html = await render({ provider: 'claude', size })

  return /data-runtime-badge[^>]*style="width: (\d+)px; height: \1px/.exec(html)?.[1]
}

test('the runtime badge keeps to about a third of a large face, and stays legible on small faces', async () => {
  assert.equal(await badge(24), '11')
  assert.equal(await badge(28), '14')
  assert.equal(await badge(36), '14')
  assert.equal(await badge(56), '21')
  assert.equal(await badge(72), '26')
})

test('the runtime badge sits on the circle edge for characters and photos', async () => {
  for (const avatar of ['07-ada', 'https://lh3.googleusercontent.com/a/photo']) {
    const html = await render({ avatar, provider: 'claude', size: 28 })
    const position = /data-runtime-badge[^>]*right: (-?[\d.]+)px; bottom: \1px/.exec(html)

    assert.ok(position, html)
    assert.ok(Math.abs(Number(position[1]) - (7 - 28 / Math.sqrt(8))) < 0.001)
  }
})

test('a cluster face (no badge) keeps the disc within its slot and insets the artwork', async () => {
  const html = await render({
    avatarBackground: 'sky',
    showBadge: false,
    provider: 'claude',
    size: 18,
  })

  assert.match(html, /data-avatar-background[^>]*width: 18px; height: 18px/)
  assert.match(html, /<img[^>]*scale: 0\.84/)
  assert.doesNotMatch(html, /data-runtime-badge/)
})

test('an update for another Bot does not re-render this face; its own update does', async () => {
  publishRuntimeStates([['quiet-bot', { state: 'idle' }]])
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  let commits = 0
  const tree = createElement(
    Profiler,
    {
      id: 'face',
      onRender: () => {
        commits++
      },
    },
    createElement(AgentAvatar, { agentId: 'quiet-bot', avatar: 'codaba' }),
  )

  await act(() => root.render(tree))
  const before = commits

  await act(() => publishRuntimeStates([['other-bot', { state: 'active' }]]))
  await act(() => publishRuntimeStates([['other-bot', { state: 'idle' }]]))
  assert.equal(commits, before)
  await act(() => publishRuntimeStates([['quiet-bot', { state: 'active' }]]))
  assert.equal(commits, before + 1)
  assert.equal(drawn(container.innerHTML), 'developer/64/trabalhando-1')
  await act(() => root.unmount())
})
