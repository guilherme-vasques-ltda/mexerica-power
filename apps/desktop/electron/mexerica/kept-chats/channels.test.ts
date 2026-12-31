import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, mock, test } from 'node:test'

import type { ReadConversation } from '../../../shared/mexerica/kept-chats.ts'

const data = mkdtempSync(join(tmpdir(), 'kept-chats-app-'))
const files = () => {
  try {
    return readdirSync(join(data, 'kept-chats-v1'))
  } catch {
    return []
  }
}
let on: boolean | 'silent' | 'older' = true
let vault = true
let accounts: object[] = []
let serve: () => unknown = () => null
let open: (event: unknown, teamId: string, sessionId: string) => void = () => {}
let leaving = new AbortController()
/** Another opening, with nothing left running from this one. */
const reopen = () => {
  leaving.abort(new Error('left'))
  leaving = new AbortController()
}
const account = () => ({
  epoch: 1,
  api: 'https://a.example',
  token: 't',
  userId: 'nina',
  signal: leaving.signal,
})
const nina = { api: 'https://a.example', userInfo: { id: 'nina' } }

mock.module('../return-reminder/channels.ts', {
  namedExports: {
    confirmReminderConversations: async () => {},
    forgetConversationReminder: () => {},
    refusesReminderConversation: () => false,
  },
})

mock.module('electron', {
  namedExports: {
    app: { getPath: () => data },
    ipcMain: {
      on: (_name: string, handler: typeof open) => {
        open = handler
      },
    },
    safeStorage: {
      isEncryptionAvailable: () => vault,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptString: (value: string) => Buffer.from(value).map((byte) => byte ^ 0x55),
      decryptString: (bytes: Buffer) => Buffer.from(bytes.map((byte) => byte ^ 0x55)).toString(),
    },
  },
})
mock.module('../../account-request.ts', {
  namedExports: {
    signedIn: async () => account(),
    stillCurrent: ({ signal }: { signal: AbortSignal }) => signal.throwIfAborted(),
  },
})
mock.module('../../agent/http.ts', {
  namedExports: {
    callJson: async () => {
      if (on === 'silent') throw new Error('fetch failed')

      return on ? { keptChats: on === 'older' ? 1 : 2 } : {}
    },
  },
})
mock.module('../../agent/conversations.ts', {
  namedExports: { getConversation: async () => serve() },
})
mock.module('../../auth/config.ts', {
  namedExports: { listAccountConfigs: async () => accounts },
})

const channels = await import('./channels.ts')
const kept = await import('./keep.ts')
const read = channels.keptChatsChannels
const row = (sessionId: string) =>
  ({
    sessionId,
    title: sessionId,
    firstMessage: '',
    messageCount: 1,
    isOwner: true,
    createdAt: '2026-12-30T10:00:00.000Z',
    lastActiveAt: '2026-12-30T10:00:00.000Z',
    transcriptUpdatedAt: 'r1',
  }) as unknown as ReadConversation
const detail = (sessionId: string) => ({
  ...row(sessionId),
  messages: [
    { id: 'm', role: 'user' as const, parts: [{ type: 'text', text: `oi ${sessionId}` }] },
  ],
})
const page = (...ids: string[]) => ({
  conversations: ids.map(row),
  nextCursor: null,
  hasMore: false,
})
const sidebar = {
  scope: 'mine',
  archived: 'exclude',
  sort: 'activity',
  limit: 100,
} as const
const refusal = (code: string) => Object.assign(new Error('refused'), { code })

/** A read waits its turn behind the writes, so this ends after them however slow the disk. */
async function settle(between = () => {}) {
  for (let i = 0; i < 200; i++) {
    between()
    await read['mexerica:keptChat']({}, 't1', 'a')
  }
}

async function keepOne(sessionId = 'a', teamId = 't1') {
  kept.keepListing(account(), teamId, sidebar, page(sessionId))
  kept.keepChat(account(), teamId, { tail: 30 }, detail(sessionId))
  open({}, teamId, sessionId)
  await settle()
}

beforeEach(async () => {
  reopen()
  accounts = []
  await channels.forgetLeftChats()
  accounts = [nina]
  on = true
  serve = () => null
})
after(() => rmSync(data, { recursive: true, force: true }))

test('a chat is kept once opened, never for being read ahead', async () => {
  kept.keepListing(account(), 't1', sidebar, page('a'))
  kept.keepChat(account(), 't1', { tail: 30 }, detail('a'))
  await settle()
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
  open({}, 't1', 'a')
  await settle()
  assert.equal((await read['mexerica:keptChat']({}, 't1', 'a'))?.[0]?.text, 'oi a')
  assert.equal(await read['mexerica:keptChat']({}, 't2', 'a'), null)
  assert.deepEqual(
    (await read['mexerica:keptChats']({}, 't1')).map(({ sessionId }) => sessionId),
    ['a'],
  )
})

test('an Agent’s chat is kept whichever list comes first, and never a reserved one’s', async () => {
  const chat = { ...detail('chat'), kind: 'channel', agentSessionIds: ['bot'] } as never
  const chats = { ...page(), conversations: [{ ...row('chat'), agentSessionIds: ['bot'] }] }
  const bots = (more = {}) => ({ ...page(), conversations: [{ ...row('bot'), ...more }] })
  const texts = async () => (await read['mexerica:keptChat']({}, 't1', 'chat'))?.map((m) => m.text)

  kept.keepListing(account(), 't1', { ...sidebar, kind: 'channel' }, chats)
  kept.keepChat(account(), 't1', { tail: 30 }, chat)
  open({}, 't1', 'chat')
  await settle()
  assert.equal(await texts(), undefined)
  kept.keepListing(account(), 't1', sidebar, bots())
  await settle()
  assert.deepEqual(await texts(), ['oi chat'])
  assert.equal((await read['mexerica:keptChats']({}, 't1')).length, 2)
  reopen()
  kept.keepListing(account(), 't1', { ...sidebar, kind: 'channel' }, chats)
  kept.keepListing(account(), 't1', sidebar, bots({ reservedFromBots: true }))
  await settle()
  assert.equal(await texts(), undefined)
  assert.deepEqual(await read['mexerica:keptChats']({}, 't1'), [])
})

test('a chat that comes or goes is in the list at once', async () => {
  const listed = async () =>
    (await read['mexerica:keptChats']({}, 't1')).map(({ sessionId }) => sessionId).sort()

  for (const ids of [['a'], ['a', 'b'], ['b']]) {
    kept.keepListing(account(), 't1', sidebar, page(...ids))
    await settle()
    assert.deepEqual(await listed(), ids)
  }
})

test('a chat opened before it is listed is kept once the list brings it', async () => {
  kept.keepListing(account(), 't1', sidebar, page('a'))
  await settle()
  kept.keepChat(account(), 't1', { tail: 30 }, detail('new'))
  open({}, 't1', 'new')
  await settle()
  kept.keepListing(account(), 't1', sidebar, page('a', 'new'))
  await settle()
  const messages = await read['mexerica:keptChat']({}, 't1', 'new')

  assert.deepEqual(
    messages?.map((m) => m.text),
    ['oi new'],
  )
})

test('with the switch off nothing is written, and turning it off erases what there was', async () => {
  on = false
  await keepOne()
  assert.deepEqual(files(), [])
  reopen()
  on = true
  await keepOne()
  assert.equal(files().length, 1)
  reopen()
  on = 'silent'
  await keepOne('b')
  assert.ok(await read['mexerica:keptChat']({}, 't1', 'a'))
  on = false
  await keepOne('b')
  assert.deepEqual(files(), [])
})

test('an offer meant for an older app is taken as off', async () => {
  on = 'older'
  await keepOne()
  assert.deepEqual(files(), [])
})

test('a chat the server refuses goes, and a failed connection takes nothing', async () => {
  await keepOne()
  kept.dropChat(account(), 'a', new Error('fetch failed'))
  await settle()
  assert.ok(await read['mexerica:keptChat']({}, 't1', 'a'))
  for (const code of ['legal_consent_required', 'ai_consent_required']) {
    kept.dropChat(account(), 'a', refusal(code))
    await settle()
    assert.ok(await read['mexerica:keptChat']({}, 't1', 'a'))
  }
  kept.dropChat(account(), 'a', refusal('not_found'))
  await settle()
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
})

test('a chat deleted meanwhile goes without being opened again', async () => {
  await keepOne()
  reopen()
  serve = () => {
    throw refusal('not_found')
  }
  mock.timers.enable({ apis: ['setTimeout'] })
  kept.keepListing(account(), 't1', sidebar, page('b'))
  for (let i = 0; i < 2_000 && (await read['mexerica:keptChat']({}, 't1', 'a')); i++)
    mock.timers.tick(8_000)
  mock.timers.reset()
  await settle()
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
})

test('a team the person left takes its list and chats along', async () => {
  await keepOne('a', 't1')
  await keepOne('b', 't2')
  kept.keepOnlyTeams(account(), ['t2'])
  await settle()
  assert.deepEqual(await read['mexerica:keptChats']({}, 't1'), [])
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
  assert.ok(await read['mexerica:keptChat']({}, 't2', 'b'))
})

test('an answer on its way as the account leaves brings nothing back', async () => {
  const before = account()

  await keepOne()
  leaving.abort(new Error('left'))
  accounts = []
  await channels.forgetLeftChats()
  kept.keepListing(before, 't1', sidebar, page('a'))
  kept.keepChat(before, 't1', { tail: 30 }, detail('a'))
  await settle()
  assert.deepEqual(files(), [])
})

test('a switch that ends with the account gone erases its copy at once', async () => {
  await keepOne()
  const refusedSwitch = async () => {
    accounts = []
    throw new Error('Sign in again')
  }

  await assert.rejects(channels.thenForgetLeft(refusedSwitch()))
  assert.deepEqual(files(), [])
})

test('with no password vault, leaving still erases what an earlier opening kept', async () => {
  await keepOne()
  vault = false
  accounts = []
  await channels.forgetLeftChats()
  vault = true
  assert.deepEqual(files(), [])
})

test('back from a short drop, the same list asks again about the chats kept, once a minute', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  let asked = 0

  serve = () => {
    asked++
    throw new Error('Internal server error')
  }
  await keepOne()
  const again = async (wait: number) => {
    mock.timers.tick(wait)
    kept.keepListing(account(), 't1', sidebar, page('a'))
    await settle()
    mock.timers.tick(8_000)
    await settle()
  }

  await again(0)
  assert.equal(asked, 1)
  for (let i = 0; i < 3; i++) await again(2_000)
  assert.equal(asked, 1)
  assert.ok(await read['mexerica:keptChat']({}, 't1', 'a'))
  serve = () => {
    throw refusal('not_found')
  }
  await again(60_000)
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
  mock.timers.reset()
})

test('a chat that turns reserved leaves with the next list, its row otherwise the same', async () => {
  await keepOne()
  kept.keepListing(account(), 't1', sidebar, {
    ...page(),
    conversations: [{ ...row('a'), reservedFromBots: true }],
  })
  await settle()
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
  assert.deepEqual(await read['mexerica:keptChats']({}, 't1'), [])
})

/** Keeps chat `a`, has the server answer about it, and lists again: a refusal must outlast that. */
async function afterAnswer(answer: () => unknown, next = page('b')) {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    await keepOne()
    assert.ok(await read['mexerica:keptChat']({}, 't1', 'a'))
    serve = answer
    mock.timers.tick(60_000)
    await settle()
    kept.keepListing(account(), 't1', sidebar, next)
    await settle()

    return (await read['mexerica:keptChat']({}, 't1', 'a'))?.map(({ text }) => text) ?? null
  } finally {
    mock.timers.reset()
  }
}

for (const code of ['not_found', 'forbidden'])
  test(`a chat refused as ${code} does not return with the next list`, async () => {
    const refuse = () => {
      throw refusal(code)
    }

    assert.equal(await afterAnswer(refuse), null)
  })

test('a chat the server says is reserved does not return with the next list', async () => {
  const reserved = { ...detail('a'), reservedFromBots: true }

  assert.equal(await afterAnswer(() => reserved), null)
})

test('newer text stays when the list changes', async () => {
  const newer = { ...detail('new text'), sessionId: 'a', transcriptUpdatedAt: 'r2' }

  assert.deepEqual(await afterAnswer(() => newer, page('a', 'b')), ['oi new text'])
})

test('a chat that turned reserved does not return once it leaves the list', async () => {
  await keepOne()
  kept.keepListing(account(), 't1', sidebar, {
    ...page(),
    conversations: [{ ...row('a'), reservedFromBots: true }],
  })
  await settle()
  kept.keepListing(account(), 't1', sidebar, page('b'))
  await settle()
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
})

test('a chat of a team left does not return when another team’s list changes', async () => {
  await keepOne('a', 't1')
  await keepOne('b', 't2')
  kept.keepOnlyTeams(account(), ['t2'])
  await settle()
  kept.keepListing(account(), 't2', sidebar, page('b', 'c'))
  await settle()
  assert.equal(await read['mexerica:keptChat']({}, 't1', 'a'), null)
  assert.ok(await read['mexerica:keptChat']({}, 't2', 'b'))
})
