import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { BUTTON_LABELS } from '../../../electron/main/mexerica/skyberga/button-labels.ts'
import { exportAxLabel } from '../../../electron/main/mexerica/skyberga/decision-redaction.ts'
import { LOCALES } from '../../i18n/languages.ts'

import { ANSWER_LOCALES } from './copy.answer.ts'
import { CARD_KEYS, CARD_LOCALES } from './copy.card.ts'
import { CONTROL_LOCALES, CONTROL_PT_BR } from './copy.control.ts'
import { CROP_LOCALES } from './copy.crop.ts'
import { ENGINE_LOCALES, ENGINE_PT_BR } from './copy.engine.ts'
import { LIVE_ACT_LOCALES, LIVE_ACT_PT_BR } from './copy.live-act.ts'
import { LIVE_CAPTION_LOCALES, LIVE_CAPTION_PT_BR } from './copy.live-caption.ts'
import {
  LIVE_VOICE_CONNECTION_ACTION_EN,
  LIVE_VOICE_CONNECTION_EN,
  LIVE_VOICE_CONNECTION_STATE_EN,
} from './copy.live-voice-connection.ts'
import { LIVE_MODE_LOCALES } from './copy.live-mode-locales.ts'
import { LOCK_LOCALES, LOCK_PT_BR } from './copy.lock.ts'
import { MODE_LOCALES } from './copy.modes.ts'
import { NOTES_LOCALES, NOTES_PT_BR } from './copy.notes.ts'
import { OPEN_LOCALES, OPEN_PT_BR } from './copy.open.ts'
import { PANEL_LOCALES } from './copy.panel-locales.ts'
import { QUICK_LOCALES, QUICK_PT_BR } from './copy.quick.ts'
import { SETTINGS_LOCALES } from './copy.settings-locales.ts'
import { sky, SKY_PT_BR, skyCount } from './copy.ts'
import { MODE_COPY } from './mode.ts'

const here = import.meta.dirname
const sources = fs
  .readdirSync(here)
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => ({ file, code: fs.readFileSync(path.join(here, file), 'utf8') }))
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('every key has Portuguese text with the same placeholders', () => {
  for (const [key, portuguese] of Object.entries(SKY_PT_BR)) {
    assert.ok(portuguese.trim().length > 0, key)
    assert.deepEqual(placeholders(portuguese), placeholders(key), key)
  }
})

test('the card of the crop is in the 21 languages, with the same placeholders', () => {
  const card = ['PointAndAskCard.tsx', 'CropPreview.tsx', 'CropUnsent.tsx']
  const said = sources.filter(({ file }) => card.includes(file)).map(({ code }) => code)

  for (const { code } of LOCALES) {
    if (code === 'en' || code === 'pt-BR') continue
    for (const [key, text] of Object.entries(CROP_LOCALES[code])) {
      assert.equal(sky(key as keyof typeof SKY_PT_BR, undefined, code), text, `${code}: ${key}`)
      assert.deepEqual(placeholders(text), placeholders(key), `${code}: ${key}`)
    }
    for (const key of Object.keys(SKY_PT_BR) as (keyof typeof SKY_PT_BR)[])
      if (said.some((source) => source.includes(`'${key}'`)))
        assert.notEqual(sky(key, undefined, code), sky(key, undefined, 'en'), `${code}: ${key}`)
  }
})

test('no text of Skyberga is left in English in the other locales', () => {
  // A short label can be the same word in two languages; a sentence cannot.
  const sentences = (Object.keys(SKY_PT_BR) as (keyof typeof SKY_PT_BR)[]).filter(
    (key) => (key.replace(/\{\w+\}/g, '').match(/\p{L}+/gu)?.length ?? 0) > 3,
  )

  for (const { code } of LOCALES) {
    if (code === 'en' || code === 'pt-BR') continue
    const table: Record<string, string> = { ...PANEL_LOCALES[code], ...LIVE_MODE_LOCALES[code] }

    for (const [key, text] of Object.entries(table)) {
      assert.deepEqual(placeholders(text), placeholders(key), `${code}: ${key}`)
      assert.equal(sky(key as keyof typeof SKY_PT_BR, undefined, code), text, `${code}: ${key}`)
    }
    assert.deepEqual(
      sentences.filter((key) => sky(key, undefined, code) === sky(key, undefined, 'en')),
      [],
      code,
    )
  }
})

test('the example on the permission screen is what is really sent, in all 21 locales', () => {
  const quoted = (text: string) => text.slice(text.search(/[“「«„]/u) + 1, -1).trim()
  const same = (text: string) => text.toLowerCase().replace(/\s/gu, '')

  assert.deepEqual(Object.keys(BUTTON_LABELS).sort(), LOCALES.map(({ code }) => code).sort())
  for (const { code } of LOCALES)
    for (const [before, after] of [
      ['Button “Send to Ana Souza”', 'Button “Send to ▮▮▮▮”'],
      ['Button “Export PDF”', 'Button “Export PDF”'],
      ['Link “Contract 123.456.789-00”', 'Link “▮▮▮▮”'],
    ] as const) {
      const sent = exportAxLabel(quoted(sky(before, undefined, code)))

      assert.ok(sent, `${code}: ${before}`)
      assert.equal(
        same(sent.replace('[redacted]', '▮▮▮▮')),
        same(quoted(sky(after, undefined, code))),
      )
    }
})

test('the text falls back to English, fills placeholders and picks the plural', () => {
  assert.equal(sky('Expires in {n} s', { n: 14 }, 'en'), 'Expires in 14 s')
  assert.equal(sky('Expires in {n} s', { n: 14 }, 'pt-BR'), 'Expira em 14 s')
  assert.equal(skyCount(1, '1 part covered.', '{n} parts covered.', 'pt-BR'), '1 trecho coberto.')
  assert.equal(skyCount(3, '1 part covered.', '{n} parts covered.', 'pt-BR'), '3 trechos cobertos.')
  // Outside the browser the app reads as English.
  assert.equal(sky('Stop'), 'Stop')
})

test('saved Voice settings and call notices are translated in all 21 locales', () => {
  const texts = {
    ...LIVE_VOICE_CONNECTION_EN,
    ...LIVE_VOICE_CONNECTION_STATE_EN,
    ...LIVE_VOICE_CONNECTION_ACTION_EN,
  }

  for (const { code } of LOCALES) {
    for (const key of Object.keys(texts) as (keyof typeof texts)[]) {
      const translated = sky(key, undefined, code)

      assert.ok(translated?.trim(), `${code}: ${key}`)
      assert.deepEqual(placeholders(translated), placeholders(key), `${code}: ${key}`)
      if (code !== 'en') assert.notEqual(translated, key, `${code}: ${key}`)
    }
  }
})

test('Quick settings strings exist in all 21 app locales with matching placeholders', () => {
  const nonEnglish = LOCALES.map((item) => item.code).filter((code) => code !== 'en')
  const quickKeys = Object.keys(QUICK_PT_BR) as (keyof typeof QUICK_PT_BR)[]

  assert.equal(LOCALES.length, 21)
  for (const code of nonEnglish) {
    const table = QUICK_LOCALES[code]

    assert.ok(table, `Missing Quick locale table for ${code}`)
    for (const key of quickKeys) {
      const value = table[key]

      assert.ok(typeof value === 'string' && value.trim().length > 0, `${code}: ${key}`)
      assert.deepEqual(placeholders(value), placeholders(key), `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), value)
      assert.doesNotMatch(value, /\bmcp__/i, `${code}: ${key}`)
    }
  }
  assert.equal(sky('Skyberga Quick', undefined, 'en'), 'Skyberga Quick')
  assert.equal(sky('Skyberga Quick', undefined, 'pt-BR'), 'Skyberga Rápido')
  assert.equal(sky('Skyberga Quick', undefined, 'ja'), 'Skyberga クイック')
})

test('the engine card strings exist in all 21 app locales with matching placeholders (MEP-1078)', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = ENGINE_LOCALES[code as keyof typeof ENGINE_LOCALES]

    assert.ok(table, `Missing engine locale table for ${code}`)
    for (const key of Object.keys(ENGINE_PT_BR) as (keyof typeof ENGINE_PT_BR)[]) {
      assert.ok(table[key]?.trim(), `${code}: ${key}`)
      assert.deepEqual(placeholders(table[key]), placeholders(key), `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), table[key])
    }
  }
  assert.equal(sky('Skyberga engine', undefined, 'pt-BR'), 'Motor do Skyberga')
})

test('the Settings page strings exist in all 21 app locales, with no internal name (MEP-1212)', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en' && item.code !== 'pt-BR')) {
    const table = SETTINGS_LOCALES[code as keyof typeof SETTINGS_LOCALES]

    assert.ok(table, `Missing Settings locale table for ${code}`)
    for (const key of Object.keys(SETTINGS_LOCALES.es) as (keyof typeof SETTINGS_LOCALES.es)[]) {
      assert.ok(table[key]?.trim(), `${code}: ${key}`)
      assert.deepEqual(placeholders(table[key]), placeholders(key), `${code}: ${key}`)
      assert.equal(
        sky(key, undefined, code),
        table[key].replace(/\{\w+\}/g, (m) => m),
      )
      assert.doesNotMatch(table[key], /\bJev\b|Decisions|Realtime/, `${code}: ${key}`)
    }
    assert.notEqual(sky('Quick decisions (Jev)', undefined, code), 'Quick decisions (Jev)')
  }
  for (const key of Object.keys(SETTINGS_LOCALES.es) as (keyof typeof SETTINGS_LOCALES.es)[]) {
    assert.ok(Object.hasOwn(SKY_PT_BR, key), key)
    assert.doesNotMatch(SKY_PT_BR[key], /\bJev\b|Decisions|Realtime/, key)
  }
})

test('what Live and Act do on their own reads in all 21 app locales (MEP-1217)', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = LIVE_ACT_LOCALES[code as keyof typeof LIVE_ACT_LOCALES]

    assert.ok(table, `Missing Live act locale table for ${code}`)
    for (const key of Object.keys(LIVE_ACT_PT_BR) as (keyof typeof LIVE_ACT_PT_BR)[]) {
      assert.ok(table[key]?.trim(), `${code}: ${key}`)
      assert.deepEqual(placeholders(table[key]), placeholders(key), `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), table[key])
    }
  }
})

test('how to pause, go on, approve and end the work reads in all 21 app locales', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = CONTROL_LOCALES[code as keyof typeof CONTROL_LOCALES]

    for (const key of Object.keys(CONTROL_PT_BR) as (keyof typeof CONTROL_PT_BR)[]) {
      assert.ok(table[key].trim() && table[key] !== key, `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), table[key])
    }
  }
})

test('why the card asks at the fixed lock reads in all 21 app locales (MEP-1220)', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = LOCK_LOCALES[code as keyof typeof LOCK_LOCALES]

    assert.ok(table, `Missing lock locale table for ${code}`)
    for (const key of Object.keys(LOCK_PT_BR) as (keyof typeof LOCK_PT_BR)[]) {
      assert.ok(table[key]?.trim(), `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), table[key])
    }
  }
  assert.equal(sky('Payment|lock', undefined, 'en'), 'Payment')
})

test('the notes for apps read in all 21 app locales', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = NOTES_LOCALES[code as keyof typeof NOTES_LOCALES]

    for (const key of Object.keys(NOTES_PT_BR) as (keyof typeof NOTES_PT_BR)[]) {
      assert.ok(table[key].trim(), `${code}: ${key}`)
      assert.deepEqual(placeholders(table[key]), placeholders(key), `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), table[key], `${code}: ${key}`)
    }
  }
})

test('everything the request card says reads in all 21 app locales (MEP-2070)', () => {
  // A key with no text of its own reads in English, and nothing else notices. So the keys come from
  // the code of the card, not from the table.
  const code = sources
    .filter(({ file }) => file === 'ApprovalCard.tsx' || file === 'describe.ts')
    .map((source) => source.code)
    .join('\n')
  const said = (Object.keys(SKY_PT_BR) as (keyof typeof SKY_PT_BR)[]).filter((key) =>
    code.includes(`'${key}'`),
  )
  const lines = Object.values(MODE_COPY).flatMap(({ label, line }) => [label, line])
  // Only holes and a dot, the same in every language.
  const wordless = '{mode} · {what}'

  assert.ok(said.includes('Expires in {n} s') && said.includes('Click') && said.includes(wordless))
  for (const { code: language } of LOCALES) {
    if (language === 'en' || language === 'pt-BR') continue
    const table: Record<string, string> = {
      ...ANSWER_LOCALES[language],
      ...CARD_LOCALES[language],
      ...CONTROL_LOCALES[language],
      ...LOCK_LOCALES[language],
      ...MODE_LOCALES[language],
    }

    for (const key of [...CARD_KEYS, ...said, ...lines]) {
      if (key === wordless) continue
      assert.ok(table[key]?.trim(), `${language}: ${key}`)
      assert.deepEqual(placeholders(table[key]), placeholders(key), `${language}: ${key}`)
      assert.equal(sky(key, undefined, language), table[key], `${language}: ${key}`)
    }
  }
})

test('a text that names a mode uses the name the mode has in that language (MEP-2089)', () => {
  const names = Object.values(MODE_COPY).map(({ label }) => label)
  const citing = (Object.keys(SKY_PT_BR) as (keyof typeof SKY_PT_BR)[]).filter(
    (key) => !names.includes(key) && /\b(Act|Background)\b|Show me mode|to Show me/.test(key),
  )

  assert.ok(citing.length > 3)
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    for (const key of citing) {
      const text = sky(key, undefined, code)

      for (const name of names.filter((name) => new RegExp(`\\b${name}\\b`).test(key)))
        assert.ok(text.includes(sky(name, undefined, code)), `${code}: ${name}: ${key}`)
    }
  }
})

test('why Skyberga did not open, and what helps, reads in all 21 app locales (MEP-1614)', () => {
  const keys = Object.keys(OPEN_PT_BR) as (keyof typeof OPEN_PT_BR)[]

  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = OPEN_LOCALES[code as keyof typeof OPEN_LOCALES]

    assert.ok(table, `Missing open notice locale table for ${code}`)
    for (const key of [...keys, 'Try again', 'Close'] as const)
      assert.notEqual(sky(key, undefined, code), key, `${code}: ${key}`)
    for (const key of keys) assert.equal(sky(key, undefined, code), table[key])
    assert.equal(new Set(keys.map((key) => table[key])).size, keys.length, code)
  }
})

test('the Live caption labels exist in all 21 app locales and name no internal part', () => {
  for (const { code } of LOCALES.filter((item) => item.code !== 'en')) {
    const table = LIVE_CAPTION_LOCALES[code as keyof typeof LIVE_CAPTION_LOCALES]

    assert.ok(table, `Missing Live caption locale table for ${code}`)
    for (const key of Object.keys(LIVE_CAPTION_PT_BR) as (keyof typeof LIVE_CAPTION_PT_BR)[]) {
      assert.ok(table[key]?.trim(), `${code}: ${key}`)
      assert.equal(sky(key, undefined, code), table[key])
      assert.doesNotMatch(table[key], /engine|runtime|mcp__|composio|nuphos/i, `${code}: ${key}`)
    }
  }
  assert.equal(sky('You|caption', undefined, 'en'), 'You')
  assert.equal(sky('Now|caption', undefined, 'pt-BR'), 'Agora')
})

// The app's own i18n test reads every source file for `t(`: a literal there must exist in all
// twenty non-English locales, and anything else fails as a key it cannot read. Not even a comment may say it.
test('these files stay out of the app catalog until their keys are in every locale', () => {
  for (const { file, code } of sources) {
    assert.doesNotMatch(code, /\bt\(/, `${file} would be read as a call to the app catalog`)
    assert.doesNotMatch(code, /from '\.\.\/\.\.\/i18n'/, `${file} imports the app catalog`)
  }
})

test('the copy says Agent and preserves the mode names', () => {
  for (const key of Object.keys(SKY_PT_BR)) assert.doesNotMatch(key, /\bbots?\b/i, key)
  assert.equal(SKY_PT_BR['Show me'], 'Mostre-me')
  assert.equal(SKY_PT_BR.Act, 'Agir')
  assert.equal(SKY_PT_BR.Stop, 'Parar')
  assert.equal(SKY_PT_BR.Resume, 'Retomar')
  assert.equal(SKY_PT_BR['No silent switching.'], 'Nada muda sozinho.')
})

test('no component keeps or draws a piece of the TypeSafe key', () => {
  for (const { file, code } of sources) {
    assert.doesNotMatch(code, /\.slice\(-\d+\)|lastFour|last4|keySuffix|keyPrefix/i, file)
    assert.doesNotMatch(code, /localStorage|sessionStorage/, file)
  }
})

// Regression (B.1 item 1): the key is typed in a window of main, never in the renderer.
test('nothing here can collect the key: no password field, no method that carries it', () => {
  for (const { file, code } of sources) {
    assert.doesNotMatch(code, /type="password"|inputClasses/, `${file} has a field for a secret`)
    assert.doesNotMatch(code, /\bsaveKey\b|\(key: string\)/, `${file} takes the key as a value`)
  }
  const prototype = fs.readFileSync(path.join(here, 'prototypes/04-settings-panel.html'), 'utf8')

  assert.doesNotMatch(prototype, /•[0-9a-f]{2}/i, 'the prototype draws a piece of a key')
})
