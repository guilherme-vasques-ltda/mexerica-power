import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

let offers = { botStorage: true, tools: true, privateRooms: true }
let bergaSections = false

mock.module('../../components/channels/BotRuntimeSection', () => ({
  BotRuntimeSection: ({ bot, owned }: { bot: string; owned: boolean }) => (
    <section data-runtime={bot} data-owned={String(owned)}>
      Runtime
    </section>
  ),
}))
mock.module('../../components/channels/useBotRuntimeControl', () => ({
  useBotRuntimeControl: () => undefined,
}))
mock.module('../../lib/openedConversation', () => ({
  useOpenedConversation: () => ({ agentRuntime: 'claude-code' }),
}))
mock.module('../files/use-bot-files', () => ({
  useStorageCapabilities: () => ({ botStorage: offers.botStorage }),
}))
mock.module('../bot-tools/use-bot-tools', () => ({
  useBotToolsOffer: () => (offers.tools ? { translation: false } : null),
}))
mock.module('../private-room/use-private-room', () => ({
  usePrivateCapabilities: () => ({ privateRooms: offers.privateRooms }),
}))
mock.module('./queries', () => ({ useBergaBotSections: () => bergaSections }))
mock.module('./director/DirectorEntry', () => ({ DirectorEntry: () => null }))
mock.module('../files/BotFiles', () => ({
  BotFilesSection: ({ bot, owned }: { bot: string; owned: boolean }) => (
    <section data-files={bot} data-owned={String(owned)} />
  ),
}))
mock.module('../bot-tools/BotToolsSection', () => ({
  BotToolsSection: ({ bot, owned }: { bot: string; owned: boolean }) => (
    <section data-tools={bot} data-owned={String(owned)} />
  ),
}))
mock.module('../private-room/PrivateConversation', () => ({
  PrivateConversationSection: ({ botSessionId }: { botSessionId: string }) => (
    <section data-private={botSessionId} />
  ),
}))
mock.module('../MexeriquinhaImage', () => ({ MexeriquinhaImage: () => <img alt="" /> }))

const { BergaDetails } = await import('./BergaDetails')

const user = { id: 'u1', name: 'Ana' } as Parameters<typeof BergaDetails>[0]['user']
const render = (onOpenSession?: (id: string) => void) =>
  renderToStaticMarkup(
    <BergaDetails teamId="team-a" sessionId="berga-1" user={user} onOpenSession={onOpenSession} />,
  )

test("BERGA's details show a Bot's sections, with Runtime live for its owner", () => {
  offers = { botStorage: true, tools: true, privateRooms: true }
  const html = render()

  for (const title of ['Berga', 'Task', 'Desktop', 'Files', 'Bot tools', 'Private conversation'])
    assert.ok(html.includes(title), `${title} is shown`)
  assert.match(html, /data-runtime="berga-1" data-owned="true"/)
})

test('what BERGA cannot do is shown off, with the reason, and opens nothing', () => {
  offers = { botStorage: true, tools: true, privateRooms: true }
  const html = render()

  const off = html.match(/<button[^>]*disabled=""[^>]*>/g) ?? []

  assert.equal(off.length, 3, 'Task, Desktop and the transcription switch are off')
  assert.ok(
    off.some((button) => /role="switch"/.test(button) && /aria-checked="false"/.test(button)),
  )
  for (const why of [
    'it never uses a computer',
    'Berga keeps no files',
    'Berga runs no tools',
    'already yours alone',
  ])
    assert.ok(html.includes(why), `explains: ${why}`)
  // Files and Private conversation are plain rows, not buttons that open their screens.
  assert.equal(html.match(/<button/g)?.length, 4, 'only Close, Task, Desktop and the switch')
})

test('a section the server does not offer Bots stays out for BERGA too', () => {
  offers = { botStorage: false, tools: false, privateRooms: false }
  const html = render()

  for (const title of ['Files', 'Bot tools', 'Private conversation'])
    assert.ok(!html.includes(title), `${title} is hidden`)
  assert.ok(html.includes('Runtime'))
})

test('where the server lets BERGA use them, its Files, Bot tools and Private conversation work', () => {
  offers = { botStorage: true, tools: true, privateRooms: true }
  bergaSections = true
  const html = render()

  bergaSections = false
  assert.match(html, /data-files="berga-1" data-owned="true"/)
  assert.match(html, /data-tools="berga-1" data-owned="true"/)
  assert.match(html, /data-private="berga-1"/)
  for (const why of ['Berga keeps no files', 'Berga runs no tools', 'already yours alone'])
    assert.ok(!html.includes(why), `no longer says: ${why}`)
})

test('where the server lets BERGA work as a Bot, its card offers its Task and says nothing is off', () => {
  offers = { botStorage: true, tools: true, privateRooms: true }
  bergaSections = true
  const html = render(() => {})

  bergaSections = false
  assert.match(html, /<button[^>]*title="Open conversation"[^>]*>/)
  assert.doesNotMatch(html, /<button[^>]*disabled=""/, 'nothing on the card is off')
  assert.ok(!html.includes('Berga only coordinates'))
})
