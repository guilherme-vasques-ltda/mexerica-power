import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { conversationOwnerName } from '../../components/agent/panel/conversationMeta.ts'
import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata.ts'
import { sharerName } from '../../components/sidebar/shared-by.ts'
import { LOCALES } from '../../i18n/index.ts'

import { personName } from './removedPerson.ts'

import type { AgentConversation } from '../../api'

const removedSender = {
  type: 'user',
  id: 'u1',
  displayName: 'Removed person',
  removed: true,
  avatarURL: 'https://lh3.googleusercontent.com/a/photo',
}
const base = { version: 1, source: 'nuphos', sentAt: '2026-12-19T10:00:00Z' }

test('the label is translated in every language the app has', () => {
  for (const { code } of LOCALES.filter((l) => l.code !== 'en')) {
    const file = new URL(`../../i18n/locales/${code}.json`, import.meta.url)
    const text = (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>)[
      'Removed person'
    ]

    assert.ok(text && text !== 'Removed person', code)
  }
})

test('a removed sender gets the app label, with no photo', () => {
  const sender = parseMessageMetadata({ ...base, sender: removedSender })?.sender

  assert.deepEqual(sender, {
    type: 'user',
    id: 'u1',
    displayName: 'Removed person',
    removed: true,
  })
})

test('an agent token acting for a removed person, and a channel post by one, say so too', () => {
  const via = parseMessageMetadata({
    ...base,
    sender: {
      type: 'agent',
      id: 't1',
      displayName: 'Bot',
      onBehalfOf: { id: 'u1', displayName: 'Removed person', removed: true },
    },
  })?.sender.onBehalfOf
  const post = parseMessageMetadata({
    ...base,
    source: 'agent.resource',
    sender: { type: 'system', id: 'channel:c1', displayName: 'general' },
    channelPost: { id: 'p1', text: 'hi', more: 0, sender: removedSender },
  })?.channelPost?.sender

  assert.deepEqual(via, { id: 'u1', displayName: 'Removed person', removed: true })
  assert.equal(post?.displayName, 'Removed person')
  assert.equal(post?.avatarURL, undefined)
})

test('a quote of a removed person names them with the label', () => {
  const reply = parseMessageMetadata({
    ...base,
    sender: { type: 'user', id: 'u2', displayName: 'Bia' },
    replyTo: { id: 'p1', authorName: 'Removed person', text: 'oi', removed: true },
  })?.replyTo

  assert.deepEqual(reply, { id: 'p1', authorName: 'Removed person', text: 'oi', removed: true })
})

test('anyone not marked removed keeps their own name and photo', () => {
  const sender = parseMessageMetadata({
    ...base,
    sender: { ...removedSender, displayName: 'Ana', removed: 'true' },
  })?.sender

  assert.equal(sender?.displayName, 'Ana')
  assert.equal(sender?.removed, undefined)
  assert.equal(sender?.avatarURL, removedSender.avatarURL)
  assert.equal(personName({ name: 'Ana' }), 'Ana')
})

test('a removed owner or participant shows the label in every place that names them', () => {
  const owner = { id: 'u1', name: 'Removed person', email: '', removed: true as const }

  assert.equal(personName(owner), 'Removed person')
  assert.equal(sharerName(owner), 'Removed person')
  assert.equal(conversationOwnerName({ owner } as unknown as AgentConversation), 'Removed person')
})
