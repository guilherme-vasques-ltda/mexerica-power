import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = { window: dom, navigator: dom.navigator }

browser.IS_REACT_ACT_ENVIRONMENT = true
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const opened: string[] = []
const failed: string[] = []
let destination: string | null = null

mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string) => failed.push(title),
    error: (title: string) => failed.push(title),
  },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../files/use-bot-files', () => ({
  useStorageCapabilities: () => ({ botStorage: true }),
}))
mock.module('../chat/private-bot', () => ({
  privateDestination: async (team: string, owner: string, id: string) => {
    assert.deepEqual([team, owner, id], ['team', 'owner', 'chat'])

    return destination
  },
}))
mock.module('../../components/channels/botChannel', () => ({
  openBotChannel: (_team: string, _bot: string, open: (key: string) => void) =>
    open('agent-session:chat'),
}))
mock.module('../../components/sidebar/sidebarModeStore', () => ({ setSidebarMode: () => {} }))

const { createRoot } = await import('react-dom/client')
const { channelSeed, consumeChannelSeed } = await import('../../components/channels/channelSeed')
const { sha256 } = await import('./reference')
const { PageProposals } = await import('./PageProposals')

test('keeps B selected while viewing A and retries the same private draft once after C arrives', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const bodies = ['<b>A</b>', '<b>B</b>', '<b>C</b>'].map((value) =>
    new TextEncoder().encode(value),
  )
  const versions = await Promise.all(
    bodies.map(async (bytes, i) => ({
      version: i + 1,
      fileId: String(i),
      sha256: await sha256(bytes.buffer),
      canComment: true,
    })),
  )
  let available = versions.slice(0, 2)
  const staged: string[] = []
  const finished: [string, boolean][] = []

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      mexericaBotStorage: async () => available,
      mexericaBotStorageBytes: async (_team: string, _bot: string, id: string) =>
        bodies[Number(id)],
      mexericaStagePage: async (id: string, bytes: Uint8Array) => {
        staged.push(new TextDecoder().decode(bytes))

        return { id, files: [id + '.html'] }
      },
      mexericaFinishPage: async (id: string, keep: boolean) => finished.push([id, keep]),
    },
  })

  const click = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find(
      (item) => item.textContent === label,
    )

    assert.ok(button, label)
    await act(async () => button.click())
  }
  const afterQuery = async () => {
    for (let n = 0; n < 20 && !document.querySelector('iframe'); n += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 15)))
    assert.ok(document.querySelector('iframe'))
  }
  const origin = { teamId: 'team', botId: 'bot', artifactId: 'report', title: 'Report' }
  const output = { drive: { ...versions[1], proposal: versions[0] } }

  try {
    await act(async () =>
      root.render(<PageProposals {...origin} output={{ drive: versions[1] }} />),
    )
    assert.equal(host.querySelector('button'), null)
    await act(async () => root.render(<PageProposals {...origin} output={output} />))
    await click('Compare proposals')
    await afterQuery()
    await click('Option B · Version 2')
    await click('Choose Option B')
    await click('Option A · Version 1')
    assert.equal(document.querySelector('iframe')?.title, 'Option A')
    assert.match(document.body.textContent ?? '', /Selected: Option B/)
    const note = document.querySelector('textarea')!

    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        note,
        'Use the photo from A.',
      )
      note.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    await click('Prepare private reply')
    assert.deepEqual(failed, ['Could not prepare the draft'])
    assert.equal(channelSeed('chat'), null)

    available = versions
    destination = 'bot'
    await click('Prepare private reply')
    assert.equal(opened.length, 1)
    assert.deepEqual(staged, ['<b>A</b>', '<b>B</b>', '<b>A</b>', '<b>B</b>'])
    assert.deepEqual(
      finished.map(([, keep]) => keep),
      [false, false, true, true],
    )
    assert.match(channelSeed('chat')?.text ?? '', /option B as the starting point/)
    assert.match(channelSeed('chat')?.text ?? '', /Use the photo from A/)
    assert.deepEqual(channelSeed('chat')?.filePaths, ['report.html', 'option-b-v2.html'])
    consumeChannelSeed('chat')
    assert.equal(channelSeed('chat'), null)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    await dom.happyDOM.close()
  }
})
