import assert from 'node:assert/strict'
import test from 'node:test'

import { Window } from 'happy-dom'
import { createServer } from 'vite'

// A Bot's chip in the composer draws the Mexeriquinha AgentAvatar draws, never an old character.
const dom = new Window()

// The chip's label lookup never answers here, so only its first drawing is seen.
const api = new Proxy(
  {},
  {
    get: (_, name) =>
      name === 'apiUrlSync' ? () => 'http://127.0.0.1:1' : () => new Promise(() => {}),
  },
)

Reflect.set(dom, 'api', api)
Object.assign(globalThis, { window: dom, document: dom.document })

const server = await createServer({
  appType: 'custom',
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
})

test.after(async () => {
  await server.close()
})

const load = (path: string) =>
  server.ssrLoadModule(path).catch(async (err: unknown) => {
    await server.close()
    throw err
  })
const { renderMentionChip } = await load('/src/lib/atlasLinkMention.ts')
const { receiveAgentAvatars } = await load('/src/lib/agentAvatarChoices.ts')
const { mexeriquinhaArt } = await load('/src/mexerica/mexeriquinhas.ts')

const link = (id: string) => `https://web.mexerica.app/teams/team-1/agent/${id}`
const face = (id: string) => (renderMentionChip(link(id)) as HTMLElement).querySelector('img')

test('a Bot chip shows its Mexeriquinha, on its tint when it has one', () => {
  receiveAgentAvatars(
    [
      { sessionId: 'bot-dev', avatar: 'codaba' },
      { sessionId: 'bot-old', avatar: '07-ada', avatarBackground: 'sky' },
    ],
    Date.now(),
  )

  const dev = face('bot-dev')

  assert.equal(dev?.getAttribute('src'), '/mexerica/mexeriquinhas/developer/64/livre-1.webp')
  assert.equal(dev?.getAttribute('style'), null)
  // A stored old character draws as the Mexeriquinha its id selects, as AgentAvatar does.
  const old = face('bot-old')

  assert.equal(
    old?.getAttribute('src'),
    `/mexerica/mexeriquinhas/${mexeriquinhaArt('bot-old', '07-ada')}/64/livre-1.webp`,
  )
  assert.match(old?.getAttribute('style') ?? '', /--color-avatar-sky/)
  assert.doesNotMatch(dev?.outerHTML ?? '', /bot-avatars/)
})
