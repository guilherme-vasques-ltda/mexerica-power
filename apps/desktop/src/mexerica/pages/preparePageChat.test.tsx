import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'

import {
  channelSeed,
  consumeChannelSeed,
  seedChannelComposer,
} from '../../components/channels/channelSeed'

let archived = false
let destination: string | null = 'bot'
const finished: boolean[] = []
let afterWrite = () => {}

mock.module('../chat/private-bot', () => ({
  privateDestination: async (...args: string[]) => {
    assert.deepEqual(args, ['team', 'owner', 'chat'])

    return destination
  },
}))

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
  verify: async () => true,
}
const opened: string[] = []
const open = (id: string, team?: string) => opened.push(id, String(team))

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    api: {
      mexericaStagePage: async (id: string, html: Uint8Array, png: ArrayBuffer) => {
        assert.deepEqual([id, ...html, ...new Uint8Array(png)], ['sales', 1, 2])
        afterWrite()

        return { id: 'batch', files: ['page', 'capture'] }
      },
      mexericaFinishPage: async (id: string, keep: boolean) => {
        assert.equal(id, 'batch')
        finished.push(keep)
      },
    },
  },
})

test('append only to the Bot chat in its team, no publication or sending API', async () => {
  seedChannelComposer('chat', 'Draft')
  assert.equal(await preparePageChat(origin, 'Sales', bytes, open, 'owner', comment), true)
  assert.deepEqual(finished.splice(0), [true])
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
    await preparePageChat(origin, 'Sales', bytes, open, 'owner', {
      ...comment,
      current: () => false,
    }),
    false,
  )
  archived = true
  assert.equal(await preparePageChat(origin, 'Sales', bytes, open, 'owner', comment), false)
  archived = false
  assert.deepEqual(finished, [])
  assert.equal(channelSeed('chat'), null)
})

test('discard both files on cancellation, lost access, or a different destination after writing', async () => {
  let current = true
  const prepare = (verify = comment.verify) =>
    preparePageChat(origin, 'Sales', bytes, open, 'owner', {
      ...comment,
      current: () => current,
      verify,
    })

  afterWrite = () => {
    current = false
  }
  assert.equal(await prepare(), false)
  afterWrite = () => {}
  current = true
  await assert.rejects(
    prepare(async () => false),
    /Page changed/,
  )
  for (destination of [null, 'another']) {
    await assert.rejects(prepare(), /Private chat unavailable/)
  }
  destination = 'bot'
  assert.deepEqual(finished.splice(0), [false, false, false, false])
  assert.equal(channelSeed('chat'), null)
})

test('one chat draft for a single viewed revision with two captures and no partial handoff', async () => {
  let complete = false

  window.api.mexericaStagePage = async (_id, _bytes, screens) => {
    if (!Array.isArray(screens)) throw new Error('Expected a batch')
    assert.deepEqual(
      screens.map((s) => new Uint8Array(s)[0]),
      [1, 3],
    )

    return { id: 'batch', files: complete ? ['page', 'first', 'third'] : ['page', 'first'] }
  }
  const batch = {
    ...comment,
    text: '1. Drive v2 · Title\n2. Drive v2 · Button',
    screenshot: [Uint8Array.of(1).buffer, Uint8Array.of(3).buffer],
  }
  const send = () => preparePageChat(origin, 'Sales', bytes, open, 'owner', batch)

  await assert.rejects(send(), /Incomplete page attachments/)
  assert.equal(channelSeed('chat'), null)
  complete = true
  assert.equal(await send(), true)
  assert.deepEqual(finished.splice(0), [false, true])
  assert.deepEqual(channelSeed('chat')?.filePaths, ['page', 'first', 'third'])
  assert.equal(channelSeed('chat')?.text, 'Sales: ' + batch.text)
  consumeChannelSeed('chat')
})

test('a failed two-option draft can retry with the same files and text only once', async () => {
  const staged: string[] = []

  window.api.mexericaStagePage = async (id, html) => {
    staged.push(id, String(html[0]))

    return { id, files: [id] }
  }
  window.api.mexericaFinishPage = async (_id, keep) => {
    finished.push(keep)
  }
  const reply = {
    text: 'Use B with the photo from A.',
    otherPage: { name: 'option-b-v4', bytes: Uint8Array.of(4) },
    current: () => true,
    verify: async () => true,
  }
  const prepare = () => preparePageChat(origin, 'Sales', bytes, open, 'owner', reply)

  destination = null
  await assert.rejects(prepare(), /Private chat unavailable/)
  assert.equal(channelSeed('chat'), null)
  destination = 'bot'
  assert.equal(await prepare(), true)
  assert.deepEqual(staged, ['sales', '1', 'option-b-v4', '4', 'sales', '1', 'option-b-v4', '4'])
  assert.deepEqual(finished.splice(0), [false, false, true, true])
  assert.equal(channelSeed('chat')?.text, 'Sales: ' + reply.text)
  assert.deepEqual(channelSeed('chat')?.filePaths, ['sales', 'option-b-v4'])
  consumeChannelSeed('chat')
  assert.equal(channelSeed('chat'), null)
})
