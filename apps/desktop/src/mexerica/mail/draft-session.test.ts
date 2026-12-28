// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildAtlasError } from '../../../electron/atlas/error.ts'

import { createDraftSession } from './draft-session.ts'

import type { Draft, DraftInput, SendResult } from '../../../shared/mexerica/mail-contract.ts'
import type { DraftApi } from './draft-fields.ts'

const stored = (body: DraftInput, revision: number, patch: Partial<Draft> = {}): Draft => ({
  accountId: body.accountId,
  to: body.to,
  cc: body.cc,
  bcc: body.bcc,
  subject: body.subject,
  text: body.text,
  id: 'draft-1',
  isReply: Boolean(body.replyTo),
  attachments: [],
  state: 'draft',
  revision,
  digest: String(revision).repeat(64),
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...patch,
})

const refusal = (code: string) => buildAtlasError('refused', code)

/** A server that keeps one draft, with each call recorded. */
function server(
  answer: {
    send?: () => Promise<SendResult>
    update?: () => Promise<Draft>
    forward?: () => Promise<void>
  } = {},
) {
  const calls: unknown[][] = []
  let kept: Draft | null = null
  const api: DraftApi = {
    async createDraft(body) {
      calls.push(['create', body])
      kept = stored(body, 1)

      return kept
    },
    async forward(body) {
      calls.push(['forward', body])
      if (answer.forward) await answer.forward()
      kept = stored(body, 1)

      return { draft: kept, leftOut: ['large.zip'] }
    },
    async updateDraft(id, revision, body) {
      calls.push(['update', id, revision, body])
      if (answer.update) return answer.update()
      kept = stored(body, revision + 1)

      return kept
    },
    async drafts() {
      calls.push(['drafts'])

      return kept ? [kept] : []
    },
    async send(id, revision, digest) {
      calls.push(['send', id, revision, digest])

      return answer.send?.() ?? { state: 'sent', rejected: [], savedToSent: true }
    },
    async reopen(id, revision) {
      calls.push(['reopen', id, revision])
      kept = { ...(kept as Draft), state: 'draft', revision: revision + 1 }

      return kept
    },
    attach: async () => kept as Draft,
    removeAttachment: async () => kept as Draft,
    async deleteDraft(id) {
      calls.push(['delete', id])
      kept = null
    },
  }

  return {
    api,
    calls,
    names: () => calls.map((call) => call[0]),
    set: (next: Draft | null) => {
      kept = next
    },
    get: () => kept,
  }
}

const session = (api: DraftApi) => createDraftSession({ api, accountId: 'account-1' })

test('an empty composer writes nothing', async () => {
  const fake = server()
  const writing = session(fake.api)

  await writing.save()
  await writing.flush()

  assert.deepEqual(fake.calls, [])
})

test('send saves what is on screen first and uses that revision and digest', async () => {
  const fake = server()
  const writing = session(fake.api)

  writing.edit({ to: 'ana@example.com', subject: 'One' })
  await writing.save()
  writing.edit({ text: 'typed after the last save' })
  const outcome = await writing.send()

  assert.equal(outcome.state, 'sent')
  assert.deepEqual(fake.names(), ['create', 'update', 'send'])
  assert.deepEqual(fake.calls[2], ['send', 'draft-1', 2, '2'.repeat(64)])
  assert.equal((fake.calls[1][3] as DraftInput).text, 'typed after the last save')
  assert.equal(writing.snapshot().done, true)
  assert.equal((await writing.send()).state, 'ignored')
})

test('a wrong or missing address never reaches the server', async () => {
  const fake = server()
  const writing = session(fake.api)

  assert.equal((await writing.send()).state, 'empty')
  writing.edit({ to: 'ana@example.com, not an address' })
  assert.equal((await writing.send()).state, 'invalid')
  assert.deepEqual(fake.calls, [])
})

const forwarding = (api: DraftApi) =>
  createDraftSession({
    api,
    accountId: 'account-1',
    prefill: {
      accountId: 'account-1',
      to: [],
      cc: [],
      bcc: [],
      subject: 'Fwd: One',
      text: 'One',
      forward: 'message-1',
    },
  })

test('a forwarded message is sent only after its files are in the draft', async () => {
  const fake = server()
  const writing = forwarding(fake.api)

  writing.edit({ to: 'ana@example.com' })
  assert.equal(writing.snapshot().files, 'waiting')
  assert.equal((await writing.send()).state, 'ignored')
  await Promise.all([writing.prepare(), writing.prepare()])
  assert.deepEqual(fake.names(), ['forward'])
  assert.equal((fake.calls[0][1] as { forward: string }).forward, 'message-1')
  assert.equal(writing.snapshot().files, null)
  assert.deepEqual(writing.snapshot().leftOut, ['large.zip'])
  writing.edit({ text: 'Two' })
  assert.equal((await writing.send()).state, 'sent')
  assert.deepEqual(fake.names(), ['forward', 'update', 'send'])
  assert.equal('forward' in (fake.calls[1][3] as object), false)
})

test('files that could not be copied hold the send until another try', async () => {
  let down = true
  const fake = server({
    forward: async () => {
      if (down) throw refusal('mail_unreachable')
    },
  })
  const writing = forwarding(fake.api)

  writing.edit({ to: 'ana@example.com' })
  await assert.rejects(writing.prepare())
  assert.equal(writing.snapshot().files, 'failed')
  assert.equal((await writing.send()).state, 'ignored')
  down = false
  await writing.prepare()
  assert.equal((await writing.send()).state, 'sent')
  assert.deepEqual(fake.names(), ['forward', 'forward', 'send'])
})

test('two clicks send once', async () => {
  const fake = server()
  const writing = session(fake.api)

  writing.edit({ to: 'ana@example.com' })
  await Promise.all([writing.send(), writing.send()])

  assert.equal(fake.names().filter((name) => name === 'send').length, 1)
})

test('a changed draft is read again and never sent on its own', async () => {
  const theirs = stored(
    { accountId: 'account-1', to: [], cc: [], bcc: [], subject: 'Theirs', text: '' },
    7,
  )
  const fake = server({
    send: () => {
      fake.set(theirs)

      return Promise.reject(refusal('mail_draft_changed'))
    },
  })
  const writing = session(fake.api)

  writing.edit({ to: 'ana@example.com', subject: 'Mine' })
  await assert.rejects(writing.send())

  assert.equal(fake.names().filter((name) => name === 'send').length, 1)
  assert.equal(writing.snapshot().fields.subject, 'Theirs')
  assert.equal(writing.snapshot().unconfirmed, false)
})

test('after the account is renamed the draft is read again and needs another click', async () => {
  let renamed = false
  const fake = server({
    send: () => {
      if (renamed) return Promise.resolve({ state: 'sent', rejected: [], savedToSent: true })
      renamed = true
      fake.set({ ...(fake.get() as Draft), digest: 'b'.repeat(64) })

      return Promise.reject(refusal('mail_draft_changed'))
    },
  })
  const writing = session(fake.api)

  writing.edit({ to: 'ana@example.com' })
  await assert.rejects(writing.send())
  assert.deepEqual(fake.names(), ['create', 'send', 'drafts'])
  assert.equal((await writing.send()).state, 'sent')
  assert.deepEqual(fake.calls.at(-1), ['send', 'draft-1', 1, 'b'.repeat(64)])
})

test('a draft that is being sent cannot be edited, sent or deleted', async () => {
  const fake = server()
  const sending = stored(
    { accountId: 'account-1', to: [], cc: [], bcc: [], subject: 'Going', text: '' },
    3,
    { state: 'sending' },
  )
  const writing = createDraftSession({ api: fake.api, accountId: 'account-1', draft: sending })

  writing.edit({ subject: 'late' })
  assert.equal((await writing.send()).state, 'ignored')
  await writing.discard()
  await writing.flush()

  assert.equal(writing.snapshot().fields.subject, 'Going')
  assert.equal(writing.snapshot().done, false)
  assert.deepEqual(fake.calls, [])
})

test('a delete refused because the draft started to go out shows it as it is', async () => {
  const fake = server()
  const writing = createDraftSession({
    api: { ...fake.api, deleteDraft: () => Promise.reject(refusal('mail_draft_changed')) },
    accountId: 'account-1',
  })

  writing.edit({ to: 'ana@example.com' })
  await writing.save()
  fake.set({ ...(fake.get() as Draft), state: 'sending' })

  await assert.rejects(writing.discard())
  assert.equal(writing.snapshot().draft?.state, 'sending')
})

test('a refusal from before the send says it was not sent, and keeps the draft ready', async () => {
  for (const code of [
    'mail_access_send',
    'mail_sign_in_again',
    'mail_gmail_reconnect',
    'mail_gmail_off',
    'mail_access_organize',
    'mail_outlook_unreachable',
    'mail_outlook_off',
  ]) {
    let refused = true
    const fake = server({
      send: () =>
        refused
          ? Promise.reject(refusal(code))
          : Promise.resolve({ state: 'sent', rejected: [], savedToSent: true }),
    })
    const writing = session(fake.api)

    writing.edit({ to: 'ana@example.com', subject: 'Plan' })
    await assert.rejects(writing.send())
    assert.equal(writing.snapshot().unconfirmed, false, code)
    assert.equal(writing.snapshot().draft?.state, 'draft')
    assert.equal(writing.snapshot().fields.subject, 'Plan')
    refused = false
    assert.equal((await writing.send()).state, 'sent')
  }
})

test('no clear answer holds the next send until the person says they checked', async () => {
  const fake = server({ send: () => Promise.reject(new Error('fetch failed')) })
  const writing = session(fake.api)

  writing.edit({ to: 'ana@example.com' })

  assert.equal((await writing.send()).state, 'unknown')
  assert.equal(writing.snapshot().unconfirmed, true)
  assert.equal((await writing.send()).state, 'ignored')
  assert.equal(fake.names().filter((name) => name === 'send').length, 1)
  writing.acknowledge()
  assert.equal(writing.snapshot().unconfirmed, false)
})

test('an uncertain draft is locked until it is reopened', async () => {
  const fake = server({
    send: async () => ({
      state: 'uncertain',
      draft: { ...(fake.get() as Draft), state: 'uncertain' },
    }),
  })
  const writing = session(fake.api)

  writing.edit({ to: 'ana@example.com' })

  assert.equal((await writing.send()).state, 'uncertain')
  writing.edit({ subject: 'ignored' })
  assert.equal(writing.snapshot().fields.subject, '')
  assert.equal((await writing.send()).state, 'ignored')
  await writing.reopen()
  assert.equal(writing.snapshot().draft?.state, 'draft')
  assert.equal(fake.names().filter((name) => name === 'send').length, 1)
})

test('a save refused for a newer version shows that version', async () => {
  const fake = server({ update: () => Promise.reject(refusal('mail_draft_changed')) })
  const writing = session(fake.api)

  writing.edit({ subject: 'First' })
  await writing.save()
  fake.set({ ...(fake.get() as Draft), subject: 'From elsewhere', revision: 4 })
  writing.edit({ subject: 'Second' })

  await assert.rejects(writing.save())
  assert.equal(writing.snapshot().fields.subject, 'From elsewhere')
  assert.equal(writing.snapshot().dirty, false)
})

test('a reply keeps the message it answers, and discarding removes the draft', async () => {
  const fake = server()
  const writing = createDraftSession({
    api: fake.api,
    accountId: 'account-1',
    prefill: {
      accountId: 'account-1',
      to: [{ name: '', address: 'ana@example.com' }],
      cc: [],
      bcc: [],
      subject: 'Re: hi',
      text: '',
      replyTo: 'message-1',
    },
  })

  writing.edit({ text: 'Sure' })
  await writing.save()
  assert.equal((fake.calls[0][1] as DraftInput).replyTo, 'message-1')
  await writing.discard()
  writing.edit({ text: 'late' })
  await writing.flush()

  assert.deepEqual(fake.names(), ['create', 'delete'])
})
