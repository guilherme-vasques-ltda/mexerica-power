import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { detectCode, fenceDetectedCode, formatCode } from './detect.ts'

type Shown = { text: string } | { language: string; shown: string }

const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8')) as {
  code: { name: string; text: string; parts: Shown[] }[]
  table: { name: string; text: string; parts: Shown[] }[]
  plain: string[]
  plainTable: string[]
}
const code = [...cases.code, ...cases.table]
const plain = [...cases.plain, ...cases.plainTable]
const texts = [...code.map(({ text }) => text), ...plain]
const joined = (text: string, streaming = false) =>
  detectCode(text, streaming)
    .map((part) => ('text' in part ? part.text : part.source))
    .join('')

for (const { name, text, parts } of code)
  test(`finds code: ${name}`, () => {
    assert.deepEqual(
      detectCode(text).map((part) =>
        'text' in part
          ? part
          : { language: part.language, shown: formatCode(part.language, part.source) },
      ),
      parts,
    )
  })

test('ordinary messages stay text', () => {
  for (const text of plain) assert.deepEqual(detectCode(text), [{ text }], text)
})

test('the parts joined are the message, and formatting moves only space', () => {
  for (const text of texts) {
    assert.equal(joined(text), text)
    for (const part of detectCode(text))
      if ('source' in part)
        assert.equal(
          formatCode(part.language, part.source).replace(/\s/g, ''),
          part.source.replace(/\s/g, ''),
        )
  }
})

test('JSON keeps the space inside its texts', () => {
  assert.equal(
    formatCode('json', '{"a":"x  {\\"y\\": 1}, z","b":[]}'),
    '{\n  "a": "x  {\\"y\\": 1}, z",\n  "b": []\n}',
  )
})

test('while a reply is written, code found stays found', () => {
  const reply = code.map(({ text }) => text).join('\n\nE também:\n\n')
  let before: string[] = []

  for (let end = 1; end <= reply.length; end++) {
    const text = reply.slice(0, end)
    const found = detectCode(text, true).flatMap((part) => ('source' in part ? [part.source] : []))

    assert.equal(joined(text, true), text)
    for (const [i, source] of before.entries())
      assert.ok(found[i]?.startsWith(source), `${JSON.stringify(source)} changed at ${String(end)}`)
    before = found
  }
  assert.ok(before.length > 20)
})

test('punctuation left alone after a block stays out of sight', () => {
  assert.equal(
    fenceDetectedCode('Veja {"a":1,"b":2}, e agora?'),
    'Veja \n\n```detected-json ,\n{"a":1,"b":2}\n```\n\ne agora?',
  )
  assert.equal(fenceDetectedCode('{"a":1,"b":2}?').endsWith('```\n\n?'), true)
})

test('a fence is longer than any inside the code', () => {
  const text = '{"a":"```","b":1}'

  assert.equal(fenceDetectedCode(text), '````detected-json\n' + text + '\n````')
  assert.equal(fenceDetectedCode('Olá {nome}'), 'Olá {nome}')
})

test('time grows with the size of the message, whatever is in it', () => {
  const size = 400_000
  const rows = Array.from({ length: 8_000 }, (_, id) => ({ id, texto: `linha "${String(id)}"` }))
  const heavy = [
    '/editar ' + JSON.stringify({ rows }),
    JSON.stringify({ rows }).slice(0, -1),
    ...[
      '[',
      '{"a":',
      '[[] ',
      '` {',
      '<div>\n',
      '<!--\n',
      'npm run\n',
      'npm i "a\\',
      'a:\n  b\n',
      'select a\n',
      'x = 1\n',
      'const a\n\n',
      'a,b,c\n',
      'a\tb\n',
      'a,b,c\n1,2,3\n',
    ].map((piece) => piece.repeat(size / piece.length)),
  ]

  for (const text of heavy) {
    const start = performance.now()

    assert.equal(joined(text), text)
    assert.ok(performance.now() - start < 3_000, text.slice(0, 20))
  }
})
