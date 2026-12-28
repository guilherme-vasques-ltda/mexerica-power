import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'

import {
  channelSeed,
  consumeChannelSeed,
  seedChannelComposer,
} from '../../components/channels/channelSeed'

let active = true
let allowed = true
let revision = 3
let requests = 0

mock.module('../chat/private-bot', () => ({
  privateDestination: async () => (allowed ? 'bot' : null),
}))
mock.module('../../components/channels/botChannel', () => ({
  openBotChannel: (_team: string, _bot: string, open: (key: string) => void) =>
    open('agent-session:private'),
}))
mock.module('../../i18n', () => ({ t: (text: string) => text }))
mock.module('./client', () => ({
  reviewAction: async (team: string, doc: string, action: unknown) => {
    requests++
    assert.deepEqual([team, doc, action], ['team', 'doc', { action: 'accept', id: 'comment' }])

    return { title: 'Contract', version: revision, content: 'Delivered', text: 'Friday\nplease' }
  },
}))
const { prepareAdjustment } = await import('./prepareAdjustment')
const item = {
  id: 'comment',
  documentId: 'doc',
  title: 'Contract',
  current: 4,
  version: 3,
  createdAt: '',
  text: 'Friday\nplease',
  unavailable: false,
}
const prepare = () => prepareAdjustment('team', 'user', 'bot', item, () => active)

test('only a matching private destination receives a draft, with the delivered version and no send', async () => {
  seedChannelComposer('private', 'Existing draft')
  assert.equal(await prepare(), 'private')
  assert.equal(channelSeed('private')?.text, 'Existing draft')
  consumeChannelSeed('private')
  const draft = channelSeed('private')

  assert.equal(draft?.replace, false)
  assert.match(draft?.text ?? '', /Drive · v3 · doc\n> Contract\n> Delivered/u)
  assert.match(draft?.text ?? '', /> Friday\n> please/u)
  consumeChannelSeed('private')
})

test('loss of access, wrong version or navigating away cannot seed the composer', async () => {
  const before = requests

  allowed = false
  await assert.rejects(prepare())
  allowed = true
  active = false
  await assert.rejects(prepare())
  assert.equal(requests, before)
  active = true
  revision = 4
  await assert.rejects(prepare())
  assert.equal(channelSeed('private'), null)
})
