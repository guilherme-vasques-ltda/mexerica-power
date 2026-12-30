import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'

import {
  claimComposerDrafts,
  composerDraftKey,
  loadComposerDraft,
  saveComposerDraft,
} from '../../components/agent/panel/composerDrafts'
import {
  channelSeed,
  consumeChannelSeed,
  seedChannelComposer,
} from '../../components/channels/channelSeed'

let active = true
let allowed = true
let revision = 3
let requests = 0
let disconnectAfterAccept = false
let content = 'Delivered'
let full = false
const actions: unknown[] = []
const notes: unknown[] = []
const stored = new Map<string, string>()

Object.assign(globalThis, {
  window: new EventTarget(),
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('QuotaExceededError')
      stored.set(key, value)
    },
    removeItem: (key: string) => stored.delete(key),
  },
})
claimComposerDrafts('user')
const chat = composerDraftKey('team', 'private')
const keep = (text: string) => saveComposerDraft(chat, { text, filePaths: [], folderPaths: [] })
/** What the composer does with a seed: takes it, and saves its draft a moment later. */
const take = () => {
  const text = channelSeed('private')!.text

  consumeChannelSeed('private')

  return text
}

mock.module('../chat/private-bot', () => ({
  privateDestination: async () => (allowed ? 'bot' : null),
}))
mock.module('../../components/channels/botChannel', () => ({
  openBotChannel: (_team: string, _bot: string, open: (key: string) => void) =>
    open('agent-session:private'),
}))
mock.module('../../i18n', () => ({ t: (text: string) => text }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => {}, info: (text: string) => notes.push(text) },
}))
mock.module('./client', () => ({
  reviewAction: async (team: string, doc: string, action: { action: string; id: string }) => {
    requests++
    assert.deepEqual([team, doc, action.id], ['team', 'doc', 'comment'])
    actions.push(action.action)
    if (action.action === 'prepared') return { ok: true }
    if (disconnectAfterAccept && action.action === 'accept') active = false

    return {
      title: 'Contract',
      version: revision,
      content,
      text: 'Friday\nplease',
      recoverable: true,
    }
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
  keep(draft!.text)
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

test('an interrupted acceptance resumes the same draft and finishes only after it opens', async () => {
  revision = 3
  disconnectAfterAccept = true
  const before = actions.length

  await assert.rejects(prepare())
  assert.equal(channelSeed('private'), null)
  active = true
  disconnectAfterAccept = false

  assert.equal(
    await prepareAdjustment('team', 'user', 'bot', { ...item, accepted: true }, () => active),
    'private',
  )
  assert.deepEqual(actions.slice(before), ['accept', 'recover'])
  assert.match(channelSeed('private')?.text ?? '', /Drive · v3 · doc\n> Contract\n> Delivered/u)
  const text = take()

  assert.deepEqual(actions.slice(before), ['accept', 'recover'])
  keep(text)
  assert.deepEqual(actions.slice(before), ['accept', 'recover', 'prepared'])
  keep(`${text} edited`)
  assert.equal(actions.length, before + 3)
})

test('a draft that does not reach the disk keeps the request to resume, and says so once', async () => {
  for (const cause of ['long', 'full']) {
    const before = actions.length

    notes.length = 0
    content = cause === 'long' ? 'x'.repeat(100_001) : 'Delivered'
    await prepare()
    const text = take()

    full = cause === 'full'
    saveComposerDraft(composerDraftKey('team', 'other'), {
      text: 'Another chat',
      filePaths: [],
      folderPaths: [],
    })
    assert.equal(notes.length, 0)
    keep(text)
    keep(`${text} more`)
    assert.equal(loadComposerDraft(chat)?.text, `${text} more`)
    assert.deepEqual(actions.slice(before), ['accept'])
    assert.equal(notes.length, 1)
    full = false
    // Sent, or taken out by the person: nothing says it was kept.
    keep('')
    assert.deepEqual(actions.slice(before), ['accept'])
  }
  content = 'Delivered'
})

test('a draft that only later fits on the disk finishes the request then', async () => {
  const before = actions.length

  await prepare()
  const text = take()

  keep(`${'x'.repeat(100_000)} ${text}`)
  assert.deepEqual(actions.slice(before), ['accept'])
  keep(text)
  assert.deepEqual(actions.slice(before), ['accept', 'prepared'])
})
