import assert from 'node:assert/strict'
import test from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import {
  ZIP_LIMITS,
  buildDeliverablesZip,
  safeDeliverableName,
  safeFolderPath,
} from './exportZip.ts'

import type { ZipDeliverable } from './exportZip.ts'

const item = (over: Partial<ZipDeliverable> = {}): ZipDeliverable => ({
  folder: '',
  title: 'Plano da vitrine',
  kind: 'plan',
  content: '# Plano\n\nTexto do entregável.',
  link: null,
  ...over,
})

const keysOf = (bytes: Uint8Array) => Object.keys(unzipSync(bytes)).sort()

test('file names are safe on macOS, Windows and Linux', () => {
  const table: [string, string][] = [
    ['Plano: fase 1/2*?<>|\\', 'Plano fase 12.md'],
    ['a\u0000b\u0001c\u007fd', 'abcd.md'],
    ['CON', '_CON.md'],
    ['prn', '_prn.md'],
    ['Aux', '_Aux.md'],
    ['NUL', '_NUL.md'],
    ['COM1', '_COM1.md'],
    ['COM9', '_COM9.md'],
    ['LPT1', '_LPT1.md'],
    ['LPT9', '_LPT9.md'],
    ['con.txt', '_con.txt.md'],
    ['COM3.md', '_COM3.md'],
    ['CONSOLE', 'CONSOLE.md'],
    ['COM0', 'COM0.md'],
    ['LPT10', 'LPT10.md'],
    ['..', 'sem-titulo.md'],
    ['../segredo', 'segredo.md'],
    ['.oculto', 'oculto.md'],
    ['Plano. . ', 'Plano.md'],
    ['Relatório   ', 'Relatório.md'],
    ['Nota...', 'Nota.md'],
    ['', 'sem-titulo.md'],
    ['   ', 'sem-titulo.md'],
    ['/\\:*?"<>|', 'sem-titulo.md'],
    ['Plano.md', 'Plano.md'],
    ['Especificação da API', 'Especificação da API.md'],
  ]

  for (const [title, expected] of table) assert.equal(safeDeliverableName(title), expected, title)

  const long = safeDeliverableName('a'.repeat(200))

  assert.equal(Array.from(long).length, ZIP_LIMITS.maxNameLength)
  assert.equal(long, `${'a'.repeat(117)}.md`)
  assert.equal(Array.from(safeFolderPath('b'.repeat(200))).length, ZIP_LIMITS.maxNameLength)
})

test('folder paths keep up to three safe levels and drop traversal', () => {
  assert.equal(safeFolderPath(''), '')
  assert.equal(safeFolderPath('Documentos/Verão 1'), 'Documentos/Verão 1')
  assert.equal(safeFolderPath('a/b/c/d'), 'a/b/c')
  assert.equal(safeFolderPath('Documentos//Sub'), 'Documentos/Sub')
  assert.equal(safeFolderPath('../segredo'), 'segredo')
  assert.equal(safeFolderPath('a/../../b'), 'a/b')
  assert.equal(safeFolderPath('a:b/c*d'), 'ab/cd')
  assert.equal(safeFolderPath('CON/PRN'), '_CON/_PRN')
  assert.equal(safeFolderPath('..'), '')
})

test('items become Markdown files in their folders, with links kept in the file', () => {
  const result = buildDeliverablesZip([
    item({ folder: 'Documentos', title: 'Plano da vitrine' }),
    item({
      folder: 'Documentos',
      title: 'Página de vendas',
      kind: 'file',
      content: '',
      link: 'https://example.com/vendas',
    }),
    item({ folder: 'Revisões/Dezembro/Cliente/Extra', title: 'Revisão' }),
  ])

  assert.equal(result.ok, true)
  if (!result.ok) return
  const zip = unzipSync(result.bytes)

  assert.deepEqual(Object.keys(zip).sort(), [
    'Documentos/Plano da vitrine.md',
    'Documentos/Página de vendas.md',
    'Revisões/Dezembro/Cliente/Revisão.md',
  ])
  assert.equal(
    strFromU8(zip['Documentos/Página de vendas.md']!),
    '[Página de vendas](https://example.com/vendas)\n',
  )
  assert.equal(strFromU8(zip['Documentos/Plano da vitrine.md']!), '# Plano\n\nTexto do entregável.')
})

test('a file with both text and link keeps the text first, then the link', () => {
  const result = buildDeliverablesZip([
    item({
      kind: 'file',
      title: 'Página',
      content: 'Anotações da página.',
      link: 'https://example.com/pagina',
    }),
  ])

  assert.equal(result.ok, true)
  if (!result.ok) return
  const zip = unzipSync(result.bytes)

  assert.equal(
    strFromU8(zip['Página.md']!),
    'Anotações da página.\n\n[Página](https://example.com/pagina)\n',
  )
})

test('a title collision in the same folder becomes name-2, name-3, ignoring case', () => {
  const result = buildDeliverablesZip([
    item({ folder: 'docs', title: 'Plano' }),
    item({ folder: 'docs', title: 'Plano' }),
    item({ folder: 'docs', title: 'plano' }),
    item({ folder: 'outra', title: 'Plano' }),
  ])

  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(keysOf(result.bytes), [
    'docs/Plano-2.md',
    'docs/Plano.md',
    'docs/plano-3.md',
    'outra/Plano.md',
  ])
})

test('a colliding long name still fits the name limit', () => {
  const long = 'a'.repeat(200)
  const result = buildDeliverablesZip([item({ title: long }), item({ title: long })])

  assert.equal(result.ok, true)
  if (!result.ok) return
  const keys = keysOf(result.bytes).sort()

  assert.deepEqual(keys, [`${'a'.repeat(115)}-2.md`, `${'a'.repeat(117)}.md`])
  for (const key of keys) assert.ok(Array.from(key).length <= ZIP_LIMITS.maxNameLength)
})

test('the ZIP holds no path traversal and reads back every key and text', () => {
  const result = buildDeliverablesZip([
    item({ folder: '../fora', title: '../malicioso' }),
    item({ folder: 'CON/sub', title: 'COM1', content: 'Texto com acentos: ção' }),
  ])

  assert.equal(result.ok, true)
  if (!result.ok) return
  const zip = unzipSync(result.bytes)

  assert.deepEqual(Object.keys(zip).sort(), ['_CON/sub/_COM1.md', 'fora/malicioso.md'])
  assert.equal(strFromU8(zip['_CON/sub/_COM1.md']!), 'Texto com acentos: ção')
  for (const key of Object.keys(zip)) {
    assert.equal(key.includes('..'), false)
    assert.equal(key.includes('\\'), false)
    assert.equal(key.startsWith('/'), false)
  }
})

test('200 items are allowed and 201 are refused with the reason', () => {
  const items = (count: number) =>
    Array.from({ length: count }, (_, index) => item({ title: `Item ${index + 1}` }))

  const atLimit = buildDeliverablesZip(items(200))

  assert.equal(atLimit.ok, true)
  if (atLimit.ok) assert.equal(atLimit.count, 200)
  const above = buildDeliverablesZip(items(201))

  assert.deepEqual(above, {
    ok: false,
    reason: 'too_many_items',
    count: 201,
    limit: 200,
  })
})

test('up to 50 MB of text is allowed and above it is refused with the reason', () => {
  const half = 25 * 1024 * 1024

  const atLimit = buildDeliverablesZip([
    item({ title: 'A', content: 'a'.repeat(half) }),
    item({ title: 'B', content: 'b'.repeat(half) }),
  ])

  assert.equal(atLimit.ok, true)
  if (atLimit.ok) assert.equal(atLimit.bytesIn, ZIP_LIMITS.maxBytes)
  const above = buildDeliverablesZip([
    item({ title: 'A', content: 'a'.repeat(ZIP_LIMITS.maxBytes + 1) }),
  ])

  assert.deepEqual(above, {
    ok: false,
    reason: 'too_large',
    bytes: ZIP_LIMITS.maxBytes + 1,
    limit: ZIP_LIMITS.maxBytes,
  })
})
