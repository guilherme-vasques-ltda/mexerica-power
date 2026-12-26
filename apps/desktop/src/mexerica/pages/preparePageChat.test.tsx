import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'

import {
  channelSeed,
  consumeChannelSeed,
  seedChannelComposer,
} from '../../components/channels/channelSeed'

let archived = false

mock.module('../../components/channels/botChannel', () => ({
  openBotChannel: (team: string, bot: string, open: (key: string) => void, fail: () => void) => {
    assert.deepEqual([team, bot], ['team', 'bot'])
    if (archived) fail()
    else open('agent-session:chat')
  },
}))
mock.module('../../components/sidebar/sidebarModeStore', () => ({ setSidebarMode: () => {} }))
mock.module('../../i18n', () => ({ t: () => 'Sales: ' }))
const { preparePageChat } = await import('./preparePageChat')
const origin = { teamId: 'team', botId: 'bot', artifactId: 'sales' }
const bytes = new Uint8Array([1])
const comment = {
  text: 'Drive v1 · one',
  screenshot: new Uint8Array([2]).buffer,
  current: () => true,
}
const opened: string[] = []
const open = (id: string, team?: string) => opened.push(id, String(team))

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    api: {
      savePastedAttachments: async ({
        files,
      }: {
        files: { name: string; bytes: ArrayBuffer }[]
      }) => {
        assert.deepEqual(
          files.map((f) => [f.name, ...new Uint8Array(f.bytes)]),
          [
            ['sales.html', 1],
            ['sales.png', 2],
          ],
        )

        return ['page', 'capture']
      },
    },
  },
})

test('append only to the Bot chat in its team, no publication or sending API', async () => {
  seedChannelComposer('chat', 'Draft')
  assert.equal(await preparePageChat(origin, 'Sales', bytes, open, comment), true)
  assert.deepEqual(opened, ['chat', 'team'])
  assert.equal(channelSeed('chat')?.text, 'Draft')
  consumeChannelSeed('chat')
  assert.equal(channelSeed('chat')?.replace, false)
  assert.equal(channelSeed('chat')?.text, 'Sales: Drive v1 · one')
  assert.deepEqual(channelSeed('chat')?.filePaths, ['page', 'capture'])
  consumeChannelSeed('chat')
})

test('no draft after navigation or archive during the handoff', async () => {
  assert.equal(
    await preparePageChat(origin, 'Sales', bytes, open, { ...comment, current: () => false }),
    false,
  )
  archived = true
  assert.equal(await preparePageChat(origin, 'Sales', bytes, open, comment), false)
  assert.equal(channelSeed('chat'), null)
})
