import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentMessageReply, AgentPersistedMessage } from '../../api'
import type { BridgeReceiptSource } from '../../mexerica/bot-bridge/useBridgeReceipts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

// The agent faces drawn, by the id each was drawn for.
const faces: string[] = []

mock.module('../agent/AgentAvatar', () => ({
  AgentAvatar: ({ agentId }: { agentId: string }) => {
    faces.push(agentId)

    return null
  },
}))

// The images the post menu's Copy was asked for, as the menu described them.
const imageCopies: unknown[] = []

mock.module('../agent/panel/copyTransferImage', () => ({
  copyTransferImage: (source: unknown) => {
    imageCopies.push(source)

    return Promise.resolve()
  },
}))

const { ChannelMessages } = await import('./ChannelMessages')
const { openChannelAtPost } = await import('./postJump')
const { createRoot } = await import('react-dom/client')

const posts = Array.from(
  { length: 80 },
  (_, i) =>
    ({
      id: `m${String(i)}`,
      role: 'user',
      parts: [{ type: 'text', text: `Post ${String(i)}` }],
      createdAt: new Date(Date.UTC(2026, 10, 20, 0, i)).toISOString(),
      metadata: {
        version: 1,
        sender: { type: 'user', id: 'u1', displayName: 'Mei' },
        source: 'nuphos',
        sentAt: new Date(Date.UTC(2026, 10, 20, 0, i)).toISOString(),
      },
    }) as unknown as AgentPersistedMessage,
)

function open(
  channelId: string,
  messages = posts,
  onReply?: (reply: AgentMessageReply) => void,
  external?: BridgeReceiptSource,
) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host)
  const render = (id: string, shown: AgentPersistedMessage[]) =>
    act(() =>
      root.render(
        <ChannelMessages
          messages={shown}
          events={[]}
          agents={[]}
          viewerId="u1"
          teamId="t"
          onOpenBot={() => {}}
          onReply={onReply}
          channelId={id}
          external={external}
        />,
      ),
    )

  render(channelId, messages)

  return {
    render,
    host,
    drawn: () => host.querySelectorAll('[data-post-id]').length,
    earlier: () => host.querySelector<HTMLButtonElement>('[data-earlier-messages] button'),
    close: () => {
      act(() => root.unmount())
      host.remove()
    },
  }
}

test('out-of-order results stay under their original requests', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const ids = [
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-8444-444444444444',
  ]
  const channel = 'c-bridge'
  const expiresAt = '2026-12-20T13:00:00.000Z'
  const messages = ids.map((requestId, i) => ({ ...posts[i]!, id: `bridge-request-${requestId}` }))
  const chat = open(channel, messages, undefined, {
    requestReceipts: false,
    links: [
      {
        id,
        name: 'Muse',
        account: 'Fixture',
        provider: 'Muse',
        activation: 'manual',
        conversations: [
          {
            channel,
            kind: 'direct',
            receipts: [
              { requestId: ids[1]!, linkId: id, state: 'answered', expiresAt },
              { requestId: ids[0]!, linkId: id, state: 'recoverable', expiresAt },
              { requestId: ids[2]!, linkId: id, state: 'expired', expiresAt },
            ],
          },
        ],
      },
    ],
  })

  for (const [index, status] of [
    'Available for one more pickup',
    'Reply saved',
    'Request expired before pickup',
  ].entries()) {
    const post = chat.host.querySelector(`[data-post-id="bridge-request-${ids[index]}"]`)

    assert.equal(post?.parentElement?.nextElementSibling?.textContent, status)
  }
  chat.close()
})

test('a long chat opens with its latest posts drawn, and the rest on request', () => {
  const chat = open('c1')

  assert.equal(chat.drawn(), 30)
  act(() => chat.earlier()?.click())
  assert.equal(chat.drawn(), 80)
  assert.equal(chat.earlier(), null)
  chat.close()
})

test('a link to an earlier post opens the chat with it drawn', () => {
  openChannelAtPost('c2', 'm3')
  const chat = open('c2')

  assert.equal(chat.drawn(), 80)
  chat.close()
})

test('a guarded link to a post is asked once more right before the jump', async () => {
  const frame = () => new Promise<void>((resolve) => setTimeout(resolve, 40))

  for (const go of [true, false]) {
    const channel = go ? 'c-go' : 'c-stop'
    const missed: string[] = []

    openChannelAtPost(channel, 'm3', { onMissing: () => missed.push(channel), stillGo: () => go })
    const chat = open(channel)

    await act(frame)
    const post = chat.host.querySelector('[data-post-id="m3"]')

    assert.equal(post?.classList.contains('quote-jump-highlight'), go)
    assert.deepEqual(missed, [])
    chat.close()
  }
})

test('posts that arrive after the chat opens are drawn from the latest', () => {
  const chat = open('c3', [])

  chat.render('c3', posts)
  assert.equal(chat.drawn(), 30)
  chat.close()
})

test('a post that arrives does not draw the earlier ones again', () => {
  const reads = new Map<string, number>()
  const counted = posts.slice(0, 3).map((post) =>
    Object.defineProperty({ ...post }, 'parts', {
      get: () => {
        reads.set(post.id, (reads.get(post.id) ?? 0) + 1)

        return post.parts
      },
    }),
  )
  const same = { events: [], agents: [], onOpenBot: () => {} }
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (messages: AgentPersistedMessage[]) =>
    act(() =>
      root.render(
        <ChannelMessages {...same} messages={messages} viewerId="u1" teamId="t" channelId="c11" />,
      ),
    )

  render(counted.slice(0, 2))
  const before = [reads.get('m0'), reads.get('m1')]

  assert.ok(before[0] && before[1])
  render(counted)
  assert.deepEqual([reads.get('m0'), reads.get('m1')], before)
  assert.ok(reads.get('m2'))
  act(() => root.unmount())
})

test('another chat in the same place opens with its latest drawn', () => {
  const chat = open('c4')

  act(() => chat.earlier()?.click())
  assert.equal(chat.drawn(), 80)
  chat.render('c5', posts)
  assert.equal(chat.drawn(), 30)
  chat.close()
})

// #5107: Desktop has no native menu, so a post's own menu copies its text or the selection in it.
test('right-clicking a post offers one Copy, for the selection in it or the whole post, beside Reply', async () => {
  const copied: string[] = []
  const replies: AgentMessageReply[] = []

  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
  })
  const [first] = posts
  const teammate = {
    ...first,
    id: 'teammate-post',
    parts: [{ type: 'text', text: 'Run `bun test`, then check the **log**.' }],
    metadata: {
      ...(first?.metadata as object),
      sender: { type: 'user', id: 'u2', displayName: 'Ana' },
    },
  } as AgentPersistedMessage
  const chat = open('c8', [teammate], (reply) => replies.push(reply))
  const post = chat.host.querySelector('[data-post-id="teammate-post"]')
  const code = post?.querySelector('code')
  const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')]
  const labels = () => menuItems().map((item) => item.textContent)
  const rightClick = () =>
    act(() => {
      post?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }))
    })
  const choose = async (label: string) => {
    const item = menuItems().find((element) => element.textContent === label)

    assert.ok(item instanceof HTMLElement, label)
    await act(async () => {
      item.click()
      await Promise.resolve()
    })
  }

  assert.ok(code)
  // Nothing selected: one Copy for the whole post, then Reply.
  rightClick()
  assert.deepEqual(labels(), ['Copy', 'Reply'])
  await choose('Copy')
  assert.deepEqual(copied, ['Run `bun test`, then check the **log**.'])

  // A selection in the post: the same one Copy now copies that text.
  const range = document.createRange()
  const selection = window.getSelection()

  range.selectNodeContents(code)
  selection?.removeAllRanges()
  selection?.addRange(range)
  rightClick()
  assert.deepEqual(labels(), ['Copy', 'Reply'])
  await choose('Copy')
  assert.equal(copied.at(-1), 'bun test')

  rightClick()
  await choose('Reply')
  assert.equal(replies.length, 1)

  // A selection outside the post is not this post's to copy.
  const elsewhere = document.createElement('p')

  elsewhere.textContent = 'Somewhere else'
  document.body.appendChild(elsewhere)
  range.selectNodeContents(elsewhere)
  selection?.removeAllRanges()
  selection?.addRange(range)
  rightClick()
  assert.deepEqual(labels(), ['Copy', 'Reply'])
  await choose('Copy')
  assert.equal(copied.at(-1), 'Run `bun test`, then check the **log**.')
  selection?.removeAllRanges()
  elsewhere.remove()
  chat.close()
})

test('a chat the viewer cannot reply in still lets them copy a post', () => {
  const chat = open('c9', posts.slice(0, 1))
  const post = chat.host.querySelector('[data-post-id]')

  act(() => {
    post?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }))
  })
  assert.deepEqual(
    [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ['Copy'],
  )
  chat.close()
})

test('right-clicking an image in a post offers one Copy for that image, read from its data-transfer attributes', async () => {
  const [first] = posts
  const teammate = {
    ...first,
    id: 'image-post',
    metadata: {
      ...(first?.metadata as object),
      sender: { type: 'user', id: 'u2', displayName: 'Ana' },
    },
  } as AgentPersistedMessage
  const chat = open('c10', [teammate], () => {})
  const post = chat.host.querySelector('[data-post-id="image-post"]')
  // The shape the chat's image thumbnail draws (messageInline's thumbnail button).
  const thumbnail = document.createElement('button')

  thumbnail.dataset.transferGroupId = 'upload-1'
  thumbnail.dataset.transferFileId = 'file-7'
  thumbnail.dataset.transferContentType = 'image/png'
  const image = document.createElement('img')

  image.alt = 'overview.png'
  thumbnail.appendChild(image)
  post?.appendChild(thumbnail)
  const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')]
  const labels = () => menuItems().map((item) => item.textContent)
  const rightClick = (target: Element | null | undefined) =>
    act(() => {
      target?.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }),
      )
    })

  const choose = async (label: string) => {
    const item = menuItems().find((element) => element.textContent === label)

    assert.ok(item instanceof HTMLElement, label)
    await act(async () => {
      item.click()
      await Promise.resolve()
    })
  }

  // Even with text selected in the post, a right-click on the image copies the image.
  const range = document.createRange()
  const selection = window.getSelection()
  const text = post?.querySelector('p')

  assert.ok(text)
  range.selectNodeContents(text)
  selection?.removeAllRanges()
  selection?.addRange(range)
  rightClick(image)
  assert.deepEqual(labels(), ['Copy', 'Reply'])
  await choose('Copy')
  selection?.removeAllRanges()
  assert.deepEqual(imageCopies, [
    {
      teamId: 't',
      channelId: 'c10',
      groupId: 'upload-1',
      fileId: 'file-7',
      fileName: 'overview.png',
      contentType: 'image/png',
    },
  ])

  // The post's text is not an image, and a thumbnail without its transfer ids is not copyable:
  // there the one Copy falls back to the post's text.
  rightClick(text)
  assert.deepEqual(labels(), ['Copy', 'Reply'])
  delete thumbnail.dataset.transferGroupId
  rightClick(image)
  assert.deepEqual(labels(), ['Copy', 'Reply'])
  assert.equal(imageCopies.length, 1)
  thumbnail.remove()
  chat.close()
})

test("a post a Task wrote in its Bot's name joins the Bot's run under the Bot's face", () => {
  const post = (id: string, sourceSessionId: string) =>
    ({
      id,
      role: 'user',
      parts: [{ type: 'text', text: `Post ${id}` }],
      createdAt: '2026-11-20T09:00:00.000Z',
      metadata: {
        version: 1,
        sender: { type: 'agent', id: 'ada', displayName: 'Ada' },
        source: 'agent.thread',
        sourceSessionId,
        sentAt: '2026-11-20T09:00:00.000Z',
      },
    }) as unknown as AgentPersistedMessage

  faces.length = 0
  const chat = open('c6', [post('t1', 'a-task-under-ada'), post('b1', 'ada')])

  assert.deepEqual([...new Set(faces)], ['ada'])
  assert.equal(document.querySelectorAll('button[title="Agent details"]').length, 1)
  chat.close()
})
