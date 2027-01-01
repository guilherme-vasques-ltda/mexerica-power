// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { MAX_REPORT_TEXT_LENGTH, privateText } from './privateText.ts'

test('bearer tokens and provider keys are redacted', () => {
  assert.equal(privateText('failed: Bearer eyJhbGciOi.J9.abc-_~+/='), 'failed: Bearer [redacted]')
  assert.equal(privateText('token ghp_ABCdef0123456789'), 'token [redacted_key]')
  assert.equal(privateText('token xoxb-ABCdef0123456789'), 'token [redacted_key]')
  assert.equal(privateText('token nus_ABCdef0123456789'), 'token [redacted_key]')
  assert.equal(privateText('token nup_ABCdef0123456789'), 'token [redacted_key]')
})

test('DevOps credentials are redacted', () => {
  assert.equal(
    privateText('AWS rejected AKIAIOSFODNN7EXAMPLE'),
    'AWS rejected [redacted_aws_access_key]',
  )
  assert.equal(
    privateText('Authorization: Basic dXNlcjpwYXNzd29yZA=='),
    'Authorization: [redacted]',
  )
  assert.equal(
    privateText('JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123'),
    'JWT [redacted_jwt]',
  )
})

test('connection-string credentials are redacted', () => {
  assert.equal(
    privateText('mongodb://admin:p%40ssword@db.example.com/app'),
    'mongodb://[redacted_credentials]@db.example.com/app',
  )
  assert.equal(
    privateText('postgresql://user:secret@localhost:5432/db'),
    'postgresql://[redacted_credentials]@localhost:5432/db',
  )
})

test('secret assignments are redacted while retaining their field name', () => {
  const passwordField = ['pass', 'word'].join('')
  const passphraseField = ['pass', 'phrase'].join('')

  assert.equal(privateText('password=hunter2'), 'password=[redacted]')
  assert.equal(privateText('token: kube-token-value'), 'token: [redacted]')
  assert.equal(privateText('{"client_secret":"super-secret"}'), '{"client_secret":"[redacted]"}')
  assert.equal(
    privateText('aws_secret_access_key = abc/123+secret'),
    'aws_secret_access_key = [redacted]',
  )
  assert.equal(
    privateText(`${passwordField}="correct horse battery staple"`),
    `${passwordField}="[redacted]"`,
  )
  assert.equal(privateText(`${passphraseField}='two words'`), `${passphraseField}='[redacted]'`)
  assert.equal(
    privateText(String.raw`${passwordField}="correct\" horse battery staple"`),
    `${passwordField}="[redacted]"`,
  )
  assert.equal(
    privateText(`${passwordField}="unterminated secret\nrequest failed`),
    `${passwordField}="[redacted]\nrequest failed`,
  )
  assert.equal(privateText('status=failed'), 'status=failed')
})

test('resource and correlation identifiers remain useful for debugging', () => {
  assert.equal(
    privateText('Secret: default/my-tls-cert not found'),
    'Secret: default/my-tls-cert not found',
  )
  assert.equal(
    privateText('session_id=550e8400-e29b-41d4-a716'),
    'session_id=550e8400-e29b-41d4-a716',
  )
})

test('PEM private keys and their trailing content are redacted', () => {
  const pem = [
    'unable to load -----BEGIN PRIVATE KEY-----',
    'c3VwZXItc2VjcmV0LWtleQ==',
    '-----END PRIVATE KEY----- from disk',
  ].join('\n')

  assert.equal(privateText(pem), 'unable to load [redacted_private_key]')
})

test('an ordinary address is redacted whole', () => {
  assert.equal(privateText('no mailbox for a.b@example.com'), 'no mailbox for [redacted_email]')
})

// The bound on the label-count quantifier exists only to keep the pattern from
// backtracking super-linearly. If it is set below the real DNS maximum the
// address matches *partially* and the tail — the part that identifies the
// domain, and therefore the org — survives into the PostHog payload. A bound of
// 8 shipped once; these cases are what catches that.
test('deeply nested domains are redacted whole, not partially', () => {
  for (const labels of [8, 9, 12, 40, 127]) {
    const domain = Array.from({ length: labels }, (_, i) => `l${i}`).join('.')
    const address = `user@${domain}`
    const out = privateText(`connect failed for ${address}`)

    assert.equal(out, 'connect failed for [redacted_email]', `${labels} labels leaked: ${out}`)
    assert.ok(!out?.includes('l0'), `${labels} labels leaked a domain fragment: ${out}`)
  }
})

test('single-character labels at the DNS length limit are redacted whole', () => {
  // 127 one-octet labels is the longest legal name (253 octets).
  const domain = Array.from({ length: 127 }, () => 'a').join('.')

  assert.equal(privateText(`x@${domain}`), '[redacted_email]')
})

test('a maximum-length local part is redacted whole', () => {
  const local = 'a'.repeat(64)

  assert.equal(privateText(`${local}@example.com`), '[redacted_email]')
})

test('a maximum-length label is redacted whole', () => {
  const label = 'a'.repeat(63)

  assert.equal(privateText(`x@${label}.com`), '[redacted_email]')
})

test('reported text is capped', () => {
  const out = privateText('x'.repeat(MAX_REPORT_TEXT_LENGTH * 2))

  assert.equal(out.length, MAX_REPORT_TEXT_LENGTH)
})
test('secrets and ids after an encoded line break, tab or color code are redacted', () => {
  // Made-up values; the second of each pair is what must not be sent.
  const cases = [
    ['password=fake-hunter22', 'hunter22'],
    ['token: fake-hunter22', 'hunter22'],
    ['Authorization: fake-credential', 'fake-credential'],
    ['Bearer fake.bearer.value', 'bearer.value'],
    ['Basic ZmFrZTpmYWtlZmFrZQ==', 'ZmFrZTpm'],
    ['AKIAFAKEFAKEFAKE1234', 'FAKEFAKE'],
    ['eyJmYWtlZmFrZQ.ZmFrZWZha2U.ZmFrZXNpZw', 'ZmFrZXNp'],
    ['sk-fakefakefake123', 'fakefake'],
    ['postgres://fake:hunter22@db.invalid/x', 'hunter22'],
    ['arn:aws:iam::123456789012:role/fake-role', 'fake-role'],
    ['01234567-89ab-cdef-0123-456789abcdef', '89ab-cdef'],
    ['0123456789abcdef01234567', '89abcdef'],
  ]

  for (const [text, secret] of cases) {
    for (const lead of ['\\n', '\\t', '\\r\\n', '\u001B[31m', '\u001B[0;1m']) {
      let encoded = `failed:${lead}${text}`

      for (let depth = 0; depth < 3; depth += 1) {
        const message = privateText(encoded)

        assert.ok(!message.includes(secret), message)
        encoded = JSON.stringify(encoded)
      }
    }
  }
})

test('a PGP private key block is redacted whole', () => {
  const label = 'PGP PRIVATE KEY BLOCK'

  assert.equal(
    privateText(`failed: -----BEGIN ${label}-----\nc3VwZXI=\n-----END ${label}-----`),
    'failed: [redacted_private_key]',
  )
})

test('model provider keys are redacted', () => {
  for (const start of ['xai-', 'AIza', 'AQ.Ab'])
    assert.equal(privateText(`token ${start}CDef0123456789`), 'token [redacted_key]')
})
