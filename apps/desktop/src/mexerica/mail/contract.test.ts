// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The app's copy of the contract against the server's file, and the only routes it can ask for.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import {
  ACCOUNT_COLORS,
  FOLDER_ROLES,
  MAIL_ACCESS,
  MAIL_FEATURES,
  MAIL_LIMITS,
  MESSAGE_ACTIONS,
  SIGN_IN_PROVIDERS,
} from '../../../shared/mexerica/mail-contract.ts'
import {
  completeSignInRequest,
  downloadPath,
  mailRequest,
  signInRequest,
  uploadRequest,
} from '../../../shared/mexerica/mail-request.ts'

import type { DraftInput, MailOp } from '../../../shared/mexerica/mail-contract.ts'

const server = await readFile(
  new URL('../../../../backend/src/mexerica/mail/contract.ts', import.meta.url),
  'utf8',
)
const app = await readFile(
  new URL('../../../shared/mexerica/mail-contract.ts', import.meta.url),
  'utf8',
)

/** The text between `start` and the line that closes it, without comments or spacing. */
function block(source: string, start: RegExp): string {
  const found = start.exec(source)

  assert.ok(found, `missing ${start.source}`)
  let depth = 0
  let body = ''

  for (const char of source.slice(found.index + found[0].length - 1)) {
    body += char
    if (char === '{' || char === '[') depth++
    if (char === '}' || char === ']') depth--
    if (depth === 0) break
  }

  return body
    .split('\n')
    .filter((line) => !['/*', '//'].some((mark) => line.trim().startsWith(mark)))
    .join('\n')
}

/** The property names of an object written one per line or between `separator`s. */
const names = (source: string, start: RegExp, separator: RegExp) =>
  block(source, start)
    .split(separator)
    .flatMap((part) => /^(\w+)(?:\??:|,$)/u.exec(part.trim())?.[1] ?? [])

const fields = (source: string, start: RegExp) => names(source, start, /[{;\n]/u)

/** `8 * 1024 * 1024` or `200_000`, as the limits are written. */
const product = (written: string) =>
  written.split('*').reduce((total, factor) => total * Number(factor.replaceAll('_', '').trim()), 1)

test('limits, colors, folder roles and actions are the server\u2019s', () => {
  const limits = Object.fromEntries(
    block(server, /export const LIMITS = \{/u)
      .split('\n')
      .flatMap((line) => {
        const [key, value] = line.trim().replace(/,$/u, '').split(': ')

        return value ? [[key, product(value)]] : []
      }),
  )
  const list = (name: string) =>
    [...block(server, new RegExp(`export const ${name} = \\[`, 'u')).matchAll(/'(\w+)'/gu)].map(
      (match) => match[1],
    )

  assert.deepEqual({ ...MAIL_LIMITS }, limits)
  assert.deepEqual([...MAIL_FEATURES], list('MAIL_FEATURES'))
  assert.deepEqual([...ACCOUNT_COLORS], list('ACCOUNT_COLORS'))
  assert.deepEqual([...FOLDER_ROLES], list('FOLDER_ROLES'))
  assert.deepEqual([...MESSAGE_ACTIONS], list('MESSAGE_ACTIONS'))
  assert.deepEqual([...SIGN_IN_PROVIDERS], list('SIGN_IN_PROVIDERS'))
  assert.deepEqual([...MAIL_ACCESS], list('MAIL_ACCESS'))
})

test('the phones know the same refusals that mean a message was not sent', () => {
  const listed = (path: string, start: RegExp, end: string) => {
    const source = readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
    const from = source.search(start)

    assert.notEqual(from, -1, path)
    const list = source.slice(from, source.indexOf(end, from))

    return [...list.matchAll(/["'](mail_\w+)["']/gu)]
      .map((match) => match[1])
      .concat(/\bchanged\b/iu.test(list) ? 'mail_draft_changed' : [])
      .filter((code, index, all) => all.indexOf(code) === index)
      .sort()
  }
  const desktop = listed(
    'desktop/src/mexerica/mail/draft-session.ts',
    /const NOT_SENT = new Set\(\[/u,
    '])',
  )

  assert.ok(desktop.includes('mail_access_send'))
  assert.deepEqual(
    listed('ios/nuphos-ios/Mexerica/Mail/MailDraftSession.swift', /static let notSent/u, '\n    ]'),
    desktop,
  )
  assert.deepEqual(
    listed(
      'android/app/src/main/java/ai/nuphos/android/mexerica/mail/MailDraftSession.kt',
      /val NOT_SENT = setOf\(/u,
      ')\n',
    ),
    desktop,
  )
})

test('every answer of the server is read with the same fields', () => {
  for (const name of [
    'MailAccount',
    'GmailChoices',
    'MailFolder',
    'MailPerson',
    'MessageSummary',
    'MessagePage',
    'MailAttachment',
    'Message',
    'CreatedDraft',
  ]) {
    const start = new RegExp(`export type ${name} = (?:MessageSummary & )?\\{`, 'u')

    assert.ok(fields(server, start).length >= 1, name)
    assert.deepEqual(fields(app, start), fields(server, start), name)
  }
})

const people = [{ name: 'Ana', address: 'ana@example.com' }]
const draft: DraftInput = {
  accountId: 'account-1',
  to: people,
  cc: [],
  bcc: people,
  subject: 'Hi',
  text: 'Body',
}
const connect = {
  address: 'ana@example.com',
  displayName: 'Ana',
  password: 'app-password',
  imap: { host: 'imap.example.com', port: 993, security: 'tls' },
  smtp: { host: 'smtp.example.com', port: 465, security: 'tls' },
} as const
const base = '/mexerica-mail/v1/team-1'
const route = (op: MailOp) => {
  const { method, path } = mailRequest('team-1', op)

  return `${method} ${path.replace(base, '')}`
}

test('each operation is exactly one route of the contract', () => {
  assert.deepEqual(
    (
      [
        { kind: 'state' },
        { kind: 'activate' },
        { kind: 'deactivate' },
        { kind: 'accounts' },
        { kind: 'followUps', body: { action: 'list' } },
        { kind: 'connect', body: connect },
        { kind: 'gmailChoices' },
        { kind: 'connectGmail', body: { address: 'ana@gmail.com', displayName: '' } },
        { kind: 'updateAccount', accountId: 'a', body: { color: 'blue' } },
        { kind: 'removeAccount', accountId: 'a' },
        { kind: 'leaveSignIn', accountId: 'a' },
        { kind: 'folders', accountId: 'a' },
        { kind: 'messages', accountId: 'a', folder: 'INBOX', q: 'x y', cursor: 'c' },
        { kind: 'message', accountId: 'a', messageId: 'm' },
        { kind: 'message', accountId: 'a', messageId: 'm', images: true },
        { kind: 'act', accountId: 'a', messageIds: ['m'], action: 'archive' },
        { kind: 'drafts' },
        { kind: 'createDraft', body: draft },
        { kind: 'forward', body: { ...draft, forward: 'm' } },
        { kind: 'updateDraft', draftId: 'd', revision: 2, body: draft },
        { kind: 'deleteDraft', draftId: 'd' },
        { kind: 'send', draftId: 'd', revision: 2, digest: 'a'.repeat(64) },
        { kind: 'reopen', draftId: 'd', revision: 2 },
        { kind: 'removeAttachment', draftId: 'd', attachmentId: 'f', revision: 2 },
      ] satisfies MailOp[]
    ).map(route),
    [
      'GET /state',
      'POST /activate',
      'POST /deactivate',
      'GET /accounts',
      'POST /follow-ups',
      'POST /accounts',
      'GET /accounts/gmail',
      'POST /accounts/gmail',
      'PATCH /accounts/a',
      'DELETE /accounts/a',
      'DELETE /accounts/a/sign-in',
      'GET /accounts/a/folders',
      'GET /accounts/a/messages?folder=INBOX&q=x+y&cursor=c',
      'GET /accounts/a/messages/m',
      'GET /accounts/a/messages/m?images=1',
      'POST /accounts/a/actions',
      'GET /drafts',
      'POST /drafts',
      'POST /drafts',
      'PUT /drafts/d',
      'DELETE /drafts/d',
      'POST /drafts/d/send',
      'POST /drafts/d/reopen',
      'DELETE /drafts/d/attachments/f?revision=2',
    ],
  )
  assert.equal(
    uploadRequest('team-1', {
      draftId: 'd',
      revision: 3,
      name: 'a b.pdf',
      type: 'application/pdf',
      bytes: new Uint8Array(1),
    }).path,
    `${base}/drafts/d/attachments?name=a+b.pdf&revision=3`,
  )
  const uploaded = (name: string) =>
    new URLSearchParams(
      uploadRequest('team-1', {
        draftId: 'd',
        revision: 1,
        name,
        type: '',
        bytes: new Uint8Array(1),
      }).path.split('?')[1],
    ).get('name') ?? ''
  const longest = Number(/name: line\((\d+)\)\.min\(1\), revision/u.exec(server)?.[1])

  assert.equal(uploaded(`${'a'.repeat(300)}.pdf`), `${'a'.repeat(longest - 4)}.pdf`)
  assert.equal(uploaded('two\nlines.txt'), 'two lines.txt')
  assert.equal(
    downloadPath('team-1', { accountId: 'a', messageId: 'm', attachmentId: 'f', name: 'x' }),
    `${base}/accounts/a/messages/m/attachments/f`,
  )
})

test('request bodies carry the fields the server\u2019s strict schemas name and no other', () => {
  const body = (op: MailOp) => Object.keys(mailRequest('team-1', op).body as object).sort()
  const named = (start: RegExp) => names(server, start, /[{\n]/u)
  const draftKeys = named(/const draftFields = \{/u).filter((key) => key !== 'replyTo')

  assert.equal(draftKeys.length, 6)

  assert.deepEqual(
    body({ kind: 'connect', body: { ...connect, username: 'ana', extra: 1 } as never }),
    named(/export const connectBody = z\s*\.object\(\{/u).sort(),
  )
  assert.deepEqual(
    body({
      kind: 'connectGmail',
      body: { address: 'ana@gmail.com', displayName: 'Ana', password: 'x' } as never,
    }),
    ['address', 'displayName'],
  )
  assert.match(server, /connectGmailBody = z\.object\(\{ address, displayName: .+\}\)\.strict\(\)/u)
  assert.deepEqual(body({ kind: 'createDraft', body: draft }), [...draftKeys].sort())
  assert.deepEqual(
    body({ kind: 'updateDraft', draftId: 'd', revision: 1, body: draft }),
    [...draftKeys, 'revision'].sort(),
  )
  assert.match(server, /createDraftBody = z\s*\.object\(\{\s*\.\.\.draftFields,[^}]*\bforward: /u)
  assert.deepEqual(
    body({ kind: 'forward', body: { ...draft, forward: 'm' } }),
    [...draftKeys, 'forward'].sort(),
  )
  assert.deepEqual(body({ kind: 'send', draftId: 'd', revision: 1, digest: 'b'.repeat(64) }), [
    'digest',
    'revision',
  ])
})

test('a sign-in carries the fields the server names, and always asks to read', () => {
  const named = (start: RegExp) => names(server, start, /[{,\n]/u).sort()
  const started = signInRequest(
    'team-1',
    { provider: 'gmail', access: ['send'], displayName: 'Ana', accountId: 'a', extra: 1 } as never,
    'i'.repeat(43),
  )
  const finished = completeSignInRequest('team-1', { state: 's', code: 'c', initiator: 'i' })

  assert.equal(started.path, `${base}/sign-in`)
  assert.deepEqual(Object.keys(started.body as object).sort(), [
    'access',
    'accountId',
    'displayName',
    'initiator',
    'provider',
  ])
  assert.match(
    server,
    /startSignInBody = z[^]+?provider:[^]+?access:[^]+?displayName:[^]+?accountId:[^]+?initiator,/u,
  )
  assert.deepEqual((started.body as { access: string[] }).access, ['read', 'send'])
  assert.equal(finished.path, `${base}/sign-in/complete`)
  assert.deepEqual(
    Object.keys(finished.body as object).sort(),
    named(/export const completeSignInBody = z\s*\.object\(\{/u)
      .concat('initiator')
      .sort(),
  )
  assert.throws(() =>
    signInRequest('team-1', { provider: 'other', access: [], displayName: '' } as never, 'i'),
  )
})

test('an id cannot leave its place in the path, and a refusal never repeats a value', () => {
  for (const id of ['..', '.', 'a/b', 'a\\b', ''])
    assert.throws(() => mailRequest('team-1', { kind: 'folders', accountId: id }))
  assert.throws(() =>
    mailRequest('team-1', { kind: 'send', draftId: 'd', revision: 1, digest: 'x' }),
  )
  assert.throws(() =>
    mailRequest('team-1', { kind: 'act', accountId: 'a', messageIds: [], action: 'read' }),
  )
  assert.throws(
    () =>
      mailRequest('team-1', {
        kind: 'connect',
        body: { ...connect, password: 'secret'.repeat(400) },
      }),
    (error: Error) => !error.message.includes('secret'),
  )
})
