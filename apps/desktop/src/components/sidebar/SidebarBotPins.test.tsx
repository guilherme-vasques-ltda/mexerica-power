// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { HTMLElement as DomElement, Window } from 'happy-dom'
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { Item, ItemMenuRequest } from './types'
import type { ContextMenuItem } from '../ContextMenu'

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../agent/channelPeople', () => ({ leaveSession: () => Promise.resolve() }))
mock.module('./BotPinFace', () => ({ BotPinFace: () => null }))
mock.module('../ContextMenu', () => ({
  ContextMenu: ({ items }: { items: ContextMenuItem[] }) =>
    createElement(
      'div',
      { role: 'menu' },
      items.map((item) =>
        'label' in item
          ? createElement('div', { key: item.key, role: 'menuitem' }, item.label)
          : null,
      ),
    ),
}))

const { SidebarBotPins } = await import('./SidebarBotPins')
const { SidebarItemContextMenu } = await import('./item-context-menu')
const bot: Item = {
  key: 'agent-session:bot',
  label: 'Review Bot',
  enabled: true,
  bot: true,
  watching: false,
}
const ignore = () => {
  /* not under test */
}

function Harness() {
  const [menu, setMenu] = useState<ItemMenuRequest | null>(null)

  return createElement(
    'div',
    null,
    createElement(SidebarBotPins, {
      bots: [bot],
      pinned: () => true,
      toggle: ignore,
      onSelect: ignore,
      onItemMenu: setMenu,
      teamId: 'team',
      children: null,
    }),
    menu &&
      createElement(SidebarItemContextMenu, {
        menu,
        teamId: 'team',
        onClose: ignore,
        canFavorite: () => true,
        favoriteMatch: () => ({ key: bot.key, label: bot.label }),
        toggleFavorite: ignore,
        renameChat: ignore,
        archiveChat: () => Promise.resolve(),
        confirmArchiveBot: ignore,
        confirmLeaveTask: ignore,
        confirmLeaveChat: ignore,
        unlinkChat: () => Promise.resolve(),
      }),
  )
}

async function withDom(
  element: ReturnType<typeof createElement>,
  check: (
    container: ReturnType<Window['document']['createElement']>,
    dom: Window,
  ) => Promise<void> | void,
) {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() => root.render(element))
    await check(container, dom)
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

test('a pinned Bot right-click shows all the normal Bot menu actions', async () => {
  await withDom(createElement(Harness), async (container, dom) => {
    const button = container.querySelector('[data-bot-pin-key]')

    assert.ok(button)
    assert.equal(button.getAttribute('aria-label'), bot.label)
    assert.equal(button.hasAttribute('title'), false)
    await act(() => {
      button.dispatchEvent(
        new dom.MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 20,
          clientY: 30,
        }),
      )
    })
    assert.deepEqual(
      [...container.querySelectorAll('[role=menuitem]')].map((item) => item.textContent),
      [
        'Unpin Agent',
        'Copy link',
        'Copy Agent code',
        'Edit Agent',
        'Change avatar',
        'Watch Agent',
        'Archive Agent',
      ],
    )
  })
})

function pins(item: Item) {
  return createElement(SidebarBotPins, {
    bots: [item],
    pinned: () => true,
    toggle: ignore,
    onSelect: ignore,
    onItemMenu: ignore,
    teamId: 'team',
    children: null,
  })
}

for (const dot of ['unread', 'waiting'] as const) {
  test(`a pinned Bot with a ${dot} dot wears no dot on its face but still says its state`, async () => {
    await withDom(pins({ ...bot, dot }), (container) => {
      const face = container.querySelector('[data-bot-pin-key]')

      assert.ok(face)
      assert.equal(face.querySelector('[role=img]'), null)
      assert.equal(
        face.getAttribute('aria-description'),
        dot === 'waiting' ? 'Needs your input' : 'Unread reply',
      )
    })
  })
}

test('a pinned Bot error mark takes the place of its dot', async () => {
  const error = createElement('span', { 'data-error-mark': true })

  await withDom(pins({ ...bot, dot: 'unread', trailing: error }), (container) => {
    assert.ok(container.querySelector('[data-bot-pin-key] [data-error-mark]'))
    assert.equal(container.querySelector('[data-bot-pin-key] [role=img]'), null)
  })
})

test('an unread pinned Bot says its newest message in a bubble instead of the dot', async () => {
  await withDom(
    pins({ ...bot, dot: 'unread', unread: true, preview: 'Deploy finished' }),
    (container) => {
      const face = container.querySelector('[data-bot-pin-key]')

      assert.ok(face)
      assert.ok(face.textContent?.includes('Deploy finished'))
      assert.equal(face.querySelector('[role=img]'), null)
    },
  )
})

test("a bubble never grows wider than the room its own column has, so it can't spill past the sidebar edge", async () => {
  await withDom(
    pins({ ...bot, dot: 'unread', unread: true, preview: 'A long message '.repeat(8) }),
    (container) => {
      const body = container.querySelector<HTMLElement>('[data-bot-pin-key] span.absolute > span')
      const room = container.querySelector<HTMLElement>('[data-bot-pin-key] span.absolute')

      assert.ok(body && room)
      assert.equal(body.style.maxWidth, room.style.width)
    },
  )
})

test('a bubble with both neighbours free still spans at most two columns', async () => {
  const quiet = (key: string): Item => ({ ...bot, key, label: key })
  const talker: Item = { ...bot, dot: 'unread', unread: true, preview: 'A long message '.repeat(8) }
  const element = createElement(SidebarBotPins, {
    bots: [quiet('a'), talker, quiet('c')],
    pinned: () => true,
    toggle: ignore,
    onSelect: ignore,
    onItemMenu: ignore,
    teamId: 'team',
    children: null,
  })

  // A 248px sidebar: three columns of 77.33px.
  Object.defineProperty(DomElement.prototype, 'clientWidth', { configurable: true, get: () => 248 })
  await withDom(element, (container) => {
    const body = container.querySelector<HTMLElement>('[data-bot-pin-key] span.absolute > span')

    assert.ok(body)
    // cell 77.33px: two columns and a gap, not the three-column span.
    assert.equal(Math.round(Number.parseFloat(body.style.maxWidth)), 159)
  }).finally(() => Reflect.deleteProperty(DomElement.prototype, 'clientWidth'))
})

test('adjacent bubbles each stay inside their own column, so one never covers the other', async () => {
  const talker = (key: string): Item => ({
    ...bot,
    key,
    label: key,
    dot: 'unread',
    unread: true,
    preview: 'A long message '.repeat(8),
  })
  const element = createElement(SidebarBotPins, {
    bots: [talker('a'), talker('b'), { ...bot, key: 'c', label: 'c' }],
    pinned: () => true,
    toggle: ignore,
    onSelect: ignore,
    onItemMenu: ignore,
    teamId: 'team',
    children: null,
  })
  const px = (value: string) => Math.round(Number.parseFloat(value))

  // A 248px sidebar: three columns of 77.33px.
  Object.defineProperty(DomElement.prototype, 'clientWidth', { configurable: true, get: () => 248 })
  await withDom(element, (container) => {
    const rooms = [...container.querySelectorAll<HTMLElement>('[data-bot-pin-key] span.absolute')]

    assert.equal(rooms.length, 2)
    // The left bubble's right neighbour is the other bubble: one column only.
    assert.equal(px(rooms[0].style.width), 77)
    for (const room of rooms) {
      const body = room.querySelector<HTMLElement>(':scope > span')

      assert.equal(px(body?.style.maxWidth ?? ''), px(room.style.width))
    }
  }).finally(() => Reflect.deleteProperty(DomElement.prototype, 'clientWidth'))
})

test('a pinned Bot whose chat types shows the typing dots on the corner of its face, not over it', async () => {
  await withDom(
    pins({
      ...bot,
      dot: 'unread',
      unread: true,
      preview: 'Deploy finished',
      typing: true,
    }),
    (container) => {
      const face = container.querySelector('[data-bot-pin-key]')

      assert.ok(face?.querySelector('[data-pin-typing] [role=status][aria-label="Thinking…"]'))
      assert.equal(
        face?.querySelector('span.absolute.-translate-y-full'),
        null,
        'no bubble over the face',
      )
      assert.ok(!face?.textContent?.includes('Deploy finished'))
      assert.equal(face?.querySelector('[role=img]'), null)
    },
  )
})

test('a waiting pinned Bot leaves its question to the Inbox: no bubble, no dot', async () => {
  await withDom(pins({ ...bot, dot: 'waiting', preview: 'Which region?' }), (container) => {
    const face = container.querySelector('[data-bot-pin-key]')

    assert.ok(face)
    assert.ok(!face.textContent?.includes('Which region?'))
    assert.equal(face.querySelector('[role=img]'), null)
    assert.equal(face.getAttribute('aria-description'), 'Needs your input')
  })
})

test('a waiting pinned Bot still says an unread message in a bubble', async () => {
  await withDom(
    pins({ ...bot, dot: 'waiting', unread: true, preview: 'Deploy finished' }),
    (container) => {
      const face = container.querySelector('[data-bot-pin-key]')

      assert.ok(face?.textContent?.includes('Deploy finished'))
      assert.equal(face?.querySelector('[role=img]'), null)
      assert.equal(face?.getAttribute('aria-description'), 'Needs your input')
    },
  )
})

test("a waiting pinned Bot never says the viewer's own newest post", async () => {
  await withDom(
    pins({ ...bot, dot: 'waiting', unread: true, preview: 'My own words', previewMine: true }),
    (container) => {
      const face = container.querySelector('[data-bot-pin-key]')

      assert.ok(!container.textContent?.includes('My own words'))
      assert.equal(face?.querySelector('[role=img]'), null)
    },
  )
})

test('a pinned Bot with an error mark shows no bubble', async () => {
  const error = createElement('span', { 'data-error-mark': true })

  await withDom(
    pins({ ...bot, dot: 'unread', unread: true, preview: 'Deploy finished', trailing: error }),
    (container) => {
      assert.ok(container.querySelector('[data-bot-pin-key] [data-error-mark]'))
      assert.ok(!container.textContent?.includes('Deploy finished'))
    },
  )
})

test('an attachment-only message shows a paperclip in its own column', async () => {
  await withDom(
    pins({ ...bot, dot: 'unread', unread: true, preview: 'Attachment' }),
    (container) => {
      assert.ok(container.querySelector('[data-bot-pin-key] [aria-label=Attachment]'))
      assert.ok(!container.querySelector('[data-bot-pin-key]')?.textContent?.includes('Attachment'))
    },
  )
})

test('a pinned Bot stays compact: a short cell with a one-line name', async () => {
  await withDom(pins(bot), (container) => {
    const button = container.querySelector<HTMLElement>('[data-bot-pin-key]')

    assert.ok(button)
    assert.ok(Number.parseInt(button.style.height, 10) <= 70)
    assert.ok(button.querySelector('span.line-clamp-1'))
  })
})

test('a pinned inactive conversation shows only the draft marker and leaves approval visible', async () => {
  const pins: Item[] = [
    { ...bot, key: 'draft', label: 'Budget', hasDraft: true },
    { ...bot, key: 'approval', label: 'Review', hasDraft: true, dot: 'waiting' },
  ]

  await withDom(
    createElement(SidebarBotPins, {
      bots: pins,
      pinned: () => true,
      toggle: ignore,
      onSelect: ignore,
      onItemMenu: ignore,
      teamId: 'team',
      children: null,
    }),
    (container) => {
      const draft = container.querySelector('[data-bot-pin-key="draft"]')
      const approval = container.querySelector('[data-bot-pin-key="approval"]')

      assert.equal(draft?.textContent, 'BudgetDraft')
      assert.equal(draft?.getAttribute('aria-description'), 'Draft')
      assert.equal(approval?.textContent, 'Review')
      assert.equal(approval?.getAttribute('aria-description'), 'Needs your input')
    },
  )
})
