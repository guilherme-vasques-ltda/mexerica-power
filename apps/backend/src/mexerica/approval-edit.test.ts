import { describe, expect, test } from 'bun:test'

import {
  LIMITS,
  applyDecision,
  canonicalJson,
  checkBody,
  checkMail,
  checkRecipient,
  checkSubject,
  digestOf,
  executionBody,
  finalDigestOf,
  readDecision,
  revisionOf,
} from './approval-edit'

import type { MailContent } from './approval-edit'

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const raw = (text: string) => new TextEncoder().encode(text)
const REVISION = `gmail.send.v1:${'a'.repeat(64)}`
const original: MailContent = Object.freeze({
  to: 'ana@example.test',
  subject: 'Relatório semanal',
  body: 'Olá,\nsegue o relatório.',
})

describe('subject', () => {
  test('accepts ordinary text and counts code points, not UTF-16 units', () => {
    expect(checkSubject('Relatório 📈')).toEqual({ ok: true, value: 'Relatório 📈' })
    expect(checkSubject('😀'.repeat(200))).toEqual({ ok: true, value: '😀'.repeat(200) })
    expect(checkSubject('a'.repeat(LIMITS.subjectCodePoints))).toMatchObject({ ok: true })
  })

  test('refuses more than 200 code points or 800 bytes', () => {
    expect(checkSubject('a'.repeat(201))).toEqual({
      ok: false,
      field: 'subject',
      problem: 'too_long',
    })
    expect(checkSubject('😀'.repeat(201))).toMatchObject({ ok: false, problem: 'too_long' })
  })

  test('refuses empty or blank text', () => {
    expect(checkSubject('')).toMatchObject({ ok: false, problem: 'empty' })
    expect(checkSubject('   ')).toMatchObject({ ok: false, problem: 'empty' })
  })

  test('refuses line breaks and every control or separator a header could split on', () => {
    for (const bad of ['a\rb', 'a\nb', 'a\r\nBcc: x@y.test', 'a\tb', 'a\u0000b', 'a\u007fb']) {
      expect(checkSubject(bad)).toMatchObject({ ok: false, problem: 'forbidden_character' })
    }
    for (const bad of ['a\u0085b', 'a\u009fb', 'a\u2028b', 'a\u2029b', 'a\ud800b']) {
      expect(checkSubject(bad)).toMatchObject({ ok: false, problem: 'forbidden_character' })
    }
  })
})

describe('body', () => {
  test('keeps tabs and line feeds and turns CRLF into LF', () => {
    expect(checkBody('a\tb\nc')).toEqual({ ok: true, value: 'a\tb\nc' })
    expect(checkBody('a\r\nb\r\n')).toEqual({ ok: true, value: 'a\nb\n' })
  })

  test('allows exactly 16 KiB of UTF-8 and no more', () => {
    expect(checkBody('a'.repeat(LIMITS.bodyBytes))).toMatchObject({ ok: true })
    expect(checkBody('a'.repeat(LIMITS.bodyBytes + 1))).toEqual({
      ok: false,
      field: 'body',
      problem: 'too_long',
    })
    expect(checkBody('é'.repeat(LIMITS.bodyBytes / 2 + 1))).toMatchObject({ problem: 'too_long' })
  })

  test('refuses a lone CR, other controls and broken surrogates', () => {
    for (const bad of ['a\rb', 'a\u0000', 'a\u0007', 'a\u007f', 'a\u0085', 'x\udc00']) {
      expect(checkBody(bad)).toMatchObject({ ok: false, problem: 'forbidden_character' })
    }
  })

  test('refuses text that is only whitespace', () => {
    expect(checkBody(' \n\t\r\n')).toMatchObject({ ok: false, problem: 'empty' })
  })

  test('never interprets HTML: markup stays literal text', () => {
    expect(checkBody('<b>oi</b>')).toEqual({ ok: true, value: '<b>oi</b>' })
  })
})

describe('recipient', () => {
  test('accepts one plain ASCII address', () => {
    expect(checkRecipient('ana.souza+relatorio@mail.example.test')).toMatchObject({ ok: true })
  })

  test('refuses lists, display names, spaces, non-ASCII and malformed addresses', () => {
    for (const bad of [
      'Ana <ana@example.test>',
      'ana@example.test, bia@example.test',
      'ana@example.test;bia@example.test',
      'ana souza@example.test',
      'ana@exemplo.tést',
      '"ana"@example.test',
      '.ana@example.test',
      'ana..b@example.test',
      'ana@example',
      'ana@-example.test',
      '@example.test',
      'ana@',
    ]) {
      expect(checkRecipient(bad)).toMatchObject({ ok: false, field: 'recipient_email' })
    }
  })

  test('refuses header injection as a forbidden character, before any other reading', () => {
    expect(checkRecipient('ana@example.test\r\nBcc: x@y.test')).toMatchObject({
      problem: 'forbidden_character',
    })
    expect(checkRecipient('ana@example.test\u2028')).toMatchObject({
      problem: 'forbidden_character',
    })
  })

  test('refuses more than 254 bytes', () => {
    const local = 'a'.repeat(64)
    const domain = `${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(10)}.test`
    const long = `${local}@${domain}`

    expect(long.length).toBeGreaterThan(LIMITS.addressBytes)
    expect(checkRecipient(long)).toMatchObject({ ok: false, problem: 'too_long' })
  })
})

describe('checkMail', () => {
  test('checks every field and normalizes the body', () => {
    expect(checkMail({ to: 'a@b.test', subject: 'Oi', body: 'x\r\ny' })).toEqual({
      ok: true,
      value: { to: 'a@b.test', subject: 'Oi', body: 'x\ny' },
    })
    expect(checkMail({ to: 'a@b.test', subject: 'O\ni', body: 'x' })).toMatchObject({
      ok: false,
      field: 'subject',
    })
  })
})

describe('readDecision', () => {
  test('reads the three decisions', () => {
    expect(readDecision(bytes({ revision: REVISION, decision: 'reject' }))).toEqual({
      ok: true,
      decision: { revision: REVISION, decision: 'reject' },
    })
    expect(readDecision(bytes({ revision: REVISION, decision: 'allow' }))).toEqual({
      ok: true,
      decision: { revision: REVISION, decision: 'allow' },
    })
    expect(
      readDecision(
        bytes({ revision: REVISION, decision: 'edit_allow', edit: { subject: 'S', body: 'B' } }),
      ),
    ).toEqual({
      ok: true,
      decision: { revision: REVISION, decision: 'edit_allow', edit: { subject: 'S', body: 'B' } },
    })
  })

  test('refuses a body over 64 KiB with 413, before reading it', () => {
    const big = new Uint8Array(LIMITS.decisionBytes + 1).fill(0x20)

    expect(readDecision(big)).toEqual({ ok: false, status: 413, code: 'payload_too_large' })
  })

  test('refuses every identifier and header-like field, even with a harmless value', () => {
    for (const key of [
      'messageId',
      'threadId',
      'eventId',
      'accountId',
      'teamId',
      'approvalId',
      'to',
      'cc',
      'bcc',
      'from',
      'replyTo',
      'headers',
      'tool',
      'connectionId',
    ]) {
      expect(
        readDecision(bytes({ revision: REVISION, decision: 'allow', [key]: 'x' })),
      ).toMatchObject({ ok: false, status: 400 })
      expect(
        readDecision(
          bytes({
            revision: REVISION,
            decision: 'edit_allow',
            edit: { subject: 'S', body: 'B', [key]: 'x' },
          }),
        ),
      ).toMatchObject({ ok: false, status: 400 })
    }
  })

  test('refuses malformed envelopes with 400', () => {
    for (const text of [
      'not json',
      '[{"revision":"r","decision":"allow"}]',
      `{"revision":"${REVISION}","decision":"allow","decision":"reject"}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":"a","subject":"b","body":"c"}}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":"a","b\\u006fdy":"c","body":"d"}}`,
      `{"revision":"${REVISION}","decision":"allow","__proto__":{"decision":"reject"}}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":"a","body":"b","\\u005f_proto__":{}}}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":"a","body":"b","constructor":{}}}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":null}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":null,"body":"b"}}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":["a"],"body":"b"}}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":"a"}}`,
      `{"revision":"${REVISION}","decision":"edit_allow"}`,
      `{"revision":"${REVISION}","decision":"allow","edit":{"subject":"a","body":"b"}}`,
      `{"revision":"${REVISION}","decision":"approve"}`,
      `{"revision":"${REVISION}","decision":1}`,
      '{"decision":"allow"}',
      '{"revision":"","decision":"allow"}',
      `{"revision":"${'x'.repeat(200)}","decision":"allow"}`,
      `{"revision":"a b","decision":"allow"}`,
      `{"revision":"${REVISION}","decision":"edit_allow","edit":{"subject":1,"body":"b"}}`,
    ]) {
      expect({ text, result: readDecision(raw(text)) }).toMatchObject({
        text,
        result: { ok: false, status: 400 },
      })
    }
  })

  test('builds a fresh object instead of reusing what it parsed', () => {
    const result = readDecision(
      bytes({ revision: REVISION, decision: 'edit_allow', edit: { subject: 'S', body: 'B' } }),
    )

    if (!result.ok || result.decision.decision !== 'edit_allow') throw new Error('expected edit')
    expect(Object.keys(result.decision)).toEqual(['revision', 'decision', 'edit'])
    expect(Object.keys(result.decision.edit)).toEqual(['subject', 'body'])
  })
})

describe('applyDecision', () => {
  test('allow sends the original exactly, in a new object', () => {
    const result = applyDecision(original, { revision: REVISION, decision: 'allow' })

    expect(result).toEqual({ ok: true, mail: { ...original } })
    if (result.ok) expect(result.mail).not.toBe(original)
  })

  test('edit replaces only subject and body; the recipient is the original, byte for byte', () => {
    const result = applyDecision(original, {
      revision: REVISION,
      decision: 'edit_allow',
      edit: { subject: 'Novo assunto', body: 'Novo\r\ncorpo' },
    })

    expect(result).toEqual({
      ok: true,
      mail: { to: original.to, subject: 'Novo assunto', body: 'Novo\ncorpo' },
    })
  })

  test('an edit must change something, even with every line ending as CRLF', () => {
    const lines: MailContent = { ...original, body: 'Olá,\nsegue\no relatório.\n' }

    for (const mail of [original, lines]) {
      expect(
        applyDecision(mail, {
          revision: REVISION,
          decision: 'edit_allow',
          edit: { subject: mail.subject, body: mail.body.replaceAll('\n', '\r\n') },
        }),
      ).toEqual({
        ok: false,
        status: 422,
        code: 'invalid_field',
        field: 'edit',
        problem: 'unchanged',
      })
    }
  })

  test('an invalid edited field is a 422 that names only the field', () => {
    expect(
      applyDecision(original, {
        revision: REVISION,
        decision: 'edit_allow',
        edit: { subject: 'Oi\r\nBcc: x@y.test', body: 'ok' },
      }),
    ).toEqual({
      ok: false,
      status: 422,
      code: 'invalid_field',
      field: 'subject',
      problem: 'forbidden_character',
    })
  })

  test('reads only own data properties of plain objects', () => {
    const inherited = Object.create({ subject: 'Herdado', body: 'Herdado' }) as {
      subject: string
      body: string
    }

    expect(
      applyDecision(original, { revision: REVISION, decision: 'edit_allow', edit: inherited }),
    ).toMatchObject({ ok: false, status: 422, field: 'edit' })

    class Edit {
      subject = 'S'
      body = 'B'
    }

    expect(
      applyDecision(original, { revision: REVISION, decision: 'edit_allow', edit: new Edit() }),
    ).toMatchObject({ ok: false, status: 422, field: 'edit' })
  })

  test('re-checks the stored original before using it', () => {
    expect(
      applyDecision({ ...original, to: 'x <a@b.test>' }, { revision: REVISION, decision: 'allow' }),
    ).toMatchObject({ ok: false, field: 'recipient_email' })
  })

  test('never changes the original object', () => {
    const before = JSON.stringify(original)

    applyDecision(original, {
      revision: REVISION,
      decision: 'edit_allow',
      edit: { subject: 'X', body: 'Y' },
    })
    expect(JSON.stringify(original)).toBe(before)
  })
})

describe('digests', () => {
  test('canonical JSON sorts keys at every level, keeps array order and tells null from absent', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,1]},"b":1}',
    )
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}')
    expect(digestOf({ a: null })).not.toBe(digestOf({}))
    expect(() => canonicalJson({ a: Number.NaN })).toThrow()
  })

  test('a digest is stable under key order and changes with any meaningful field', () => {
    const one = { account: 'ca_1', tool: { slug: 'GMAIL_SEND_EMAIL', version: 'v1' } }
    const reordered = { tool: { version: 'v1', slug: 'GMAIL_SEND_EMAIL' }, account: 'ca_1' }

    expect(digestOf(one)).toBe(digestOf(reordered))
    expect(digestOf(one)).toMatch(/^[0-9a-f]{64}$/u)
    expect(digestOf({ ...one, account: 'ca_2' })).not.toBe(digestOf(one))
  })

  test('the revision carries the contract version and binds id, snapshot, deadline and proposal', () => {
    const base = {
      approvalId: 'id-1',
      snapshotHash: 'h1',
      expiresAt: new Date('2026-12-15T10:00:00.000Z'),
      proposalDigest: 'p1',
    }
    const revision = revisionOf(base)

    expect(revision).toMatch(/^gmail\.send\.v1:[0-9a-f]{64}$/u)
    expect(revisionOf({ ...base })).toBe(revision)
    for (const change of [
      { approvalId: 'id-2' },
      { snapshotHash: 'h2' },
      { expiresAt: new Date('2026-12-15T10:00:01.000Z') },
      { proposalDigest: 'p2' },
    ]) {
      expect(revisionOf({ ...base, ...change })).not.toBe(revision)
    }
  })

  test('the execution body is serialized once, in a fixed order, with the pinned version', () => {
    const target = {
      connectedAccountId: 'ca_1',
      composioUserId: 'team:owner',
      version: '20251201_00',
      plainTextFlag: true,
    }
    const text = executionBody(target, original)

    expect(text).toBe(
      JSON.stringify({
        connected_account_id: 'ca_1',
        user_id: 'team:owner',
        arguments: {
          recipient_email: original.to,
          subject: original.subject,
          body: original.body,
          is_html: false,
        },
        version: '20251201_00',
      }),
    )
    expect(executionBody({ ...target, plainTextFlag: false }, original)).not.toContain('is_html')
    expect(executionBody(target, original)).toBe(text)
  })

  test('the final digest binds the revision, the snapshot and the exact bytes', () => {
    const base = { revision: REVISION, snapshotHash: 's', executionBody: '{"a":1}' }
    const digest = finalDigestOf(base)

    expect(finalDigestOf({ ...base, executionBody: '{"a":2}' })).not.toBe(digest)
    expect(finalDigestOf({ ...base, snapshotHash: 't' })).not.toBe(digest)
    expect(finalDigestOf({ ...base })).toBe(digest)
  })
})
