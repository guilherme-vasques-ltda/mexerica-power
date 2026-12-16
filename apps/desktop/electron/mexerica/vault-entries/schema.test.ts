import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  FIELDS,
  MAX_ENTRY_BYTES,
  botLabel,
  canonicalJson,
  checkEntry,
  maskedValues,
} from './schema.ts'
import { siteOrigin } from './site.ts'

import type { Entry } from './schema.ts'

type Vector = {
  name: string
  input: unknown
  ok: boolean
  entry?: Entry
  errors?: { field: string; code: string }[]
  botLabel?: unknown
  masked?: unknown
  canonicalBytes?: number
}
const { today, maxEntryBytes, vectors } = JSON.parse(
  readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'),
) as { today: string; maxEntryBytes: number; vectors: Vector[] }

test('the vectors every client checks against', async (t) => {
  assert.equal(maxEntryBytes, MAX_ENTRY_BYTES)
  assert.ok(vectors.some((v) => v.ok && v.canonicalBytes === MAX_ENTRY_BYTES))
  for (const vector of vectors)
    await t.test(vector.name, () => {
      const checked = checkEntry(vector.input, today)

      if (!vector.ok) return assert.deepEqual(checked, { ok: false, errors: vector.errors })
      assert.deepEqual(checked, { ok: true, entry: vector.entry })
      assert.ok(checked.ok)
      // Opening what was sealed checks the same: a normalised entry is a fixed point.
      assert.deepEqual(checkEntry(checked.entry, today), checked)
      if (vector.botLabel) assert.deepEqual(botLabel(checked.entry), vector.botLabel)
      if (vector.masked) assert.deepEqual(maskedValues(checked.entry), vector.masked)
      assert.equal(Buffer.byteLength(canonicalJson(checked.entry), 'utf8'), vector.canonicalBytes)
    })
})

test('only the site, the login and the username are Bot labels (owner, 13/12)', () => {
  const shown = Object.entries(FIELDS).flatMap(([type, specs]) =>
    specs.filter((spec) => spec.visibility === 'bot').map((spec) => `${type}.${spec.id}`),
  )

  assert.deepEqual(shown, ['site.site', 'site.login', 'login.username'])
  for (const specs of Object.values(FIELDS))
    for (const spec of specs) if (spec.kind === 'secret') assert.equal(spec.visibility, 'masked')
})

test('no masked field reaches a Bot label', () => {
  for (const vector of vectors.filter((v) => v.ok)) {
    const checked = checkEntry(vector.input, today)

    assert.ok(checked.ok)
    const label = botLabel(checked.entry)
    const masked = new Set(maskedValues(checked.entry).map(({ field }) => field))

    assert.deepEqual(
      Object.keys(label).sort(),
      label.alias === undefined ? ['fields', 'type'] : ['alias', 'fields', 'type'],
    )
    for (const field of Object.keys(label.fields)) assert.ok(!masked.has(field), vector.name)
  }
})

test('a site is only ever its origin', () => {
  assert.equal(siteOrigin('https://Example.COM/path?q=1#f'), 'https://example.com')
  assert.equal(siteOrigin('https://example.com:443'), 'https://example.com')
  for (const bad of [
    '',
    'example.com',
    'ftp://example.com',
    ['javascript', 'alert(1)'].join(':'),
    'https://u:p@example.com',
    'https://u@example.com',
  ])
    assert.equal(siteOrigin(bad), null, bad)
})

test('a login has no one-time code field: the body stays v2 for every client (MEP-804)', () => {
  const login = { v: 2, type: 'login', title: 'Conta', fields: { username: 'ana', password: 'pw' } }

  assert.deepEqual(
    FIELDS.login.map((spec) => spec.id),
    ['username', 'password'],
  )
  for (const field of ['totpUri', 'totpSecret', 'allowedDomains']) {
    const checked = checkEntry({ ...login, fields: { ...login.fields, [field]: 'x' } }, today)

    assert.deepEqual(checked, { ok: false, errors: [{ field, code: 'unknown_field' }] })
    const top = checkEntry({ ...login, [field]: 'x' }, today)

    assert.deepEqual(top, { ok: false, errors: [{ field, code: 'unknown_field' }] })
  }
  const ok = checkEntry(login, today)

  assert.ok(ok.ok)
  assert.deepEqual(botLabel(ok.entry), { type: 'login', fields: { username: 'ana' } })
  assert.deepEqual(maskedValues(ok.entry), [{ field: 'password', value: 'pw' }])
})
