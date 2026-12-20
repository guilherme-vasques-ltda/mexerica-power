import assert from 'node:assert/strict'
import test from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import {
  ZIP_LIMITS,
  buildDeliverablesZip,
  safeDeliverableName,
  safeFileName,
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
    ['COM0', '_COM0.md'],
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

const utf8 = (value: string) => new TextEncoder().encode(value).length

test('names drop every character that could act as a separator or hide text', () => {
  const table: [string, string, string][] = [
    ['fullwidth solidus', 'a\uFF0Fb', 'ab.md'],
    ['fullwidth reverse solidus', 'a\uFF3Cb', 'ab.md'],
    ['division slash', 'a\u2215b', 'ab.md'],
    ['fraction slash', 'a\u2044b', 'ab.md'],
    ['set minus', 'a\u2216b', 'ab.md'],
    ['big solidus', 'a\u29F8b\u29F9c', 'abc.md'],
    ['small reverse solidus', 'a\uFE68b', 'ab.md'],
    ['fullwidth colon', 'C\uFF1Ab', 'Cb.md'],
    ['drive letter', 'C:\\Windows', 'CWindows.md'],
    ['absolute path', '/etc/passwd', 'etcpasswd.md'],
    ['backslash traversal', '..\\..\\segredo', 'segredo.md'],
    ['two dot leader', '\u2025segredo', 'segredo.md'],
    ['fullwidth dots', '\uFF0E\uFF0E', 'sem-titulo.md'],
    ['C1 control', 'a\u0085b\u009Fc', 'abc.md'],
    ['line separators', 'a\u2028b\u2029c', 'abc.md'],
    ['bidi override', 'fatura\u202Edm.exe', 'faturadm.exe.md'],
    ['zero width', 'C\u200BO\u200DN', '_CON.md'],
    ['byte order mark', '\uFEFFPlano', 'Plano.md'],
    ['lone surrogate', 'a\uD800b', 'ab.md'],
    ['private use', 'a\uE000b', 'ab.md'],
    ['tab and newline', 'a\tb\nc', 'abc.md'],
  ]

  for (const [label, title, expected] of table)
    assert.equal(safeDeliverableName(title), expected, label)
})

test('reserved Windows names are escaped with or without extension, in any case', () => {
  const table: [string, string][] = [
    ['con', '_con.md'],
    ['Con.md', '_Con.md'],
    ['NUL.tar.gz', '_NUL.tar.gz.md'],
    ['AUX ', '_AUX.md'],
    ['aux .txt', '_aux .txt.md'],
    ['PRN...', '_PRN.md'],
    ['COM0', '_COM0.md'],
    ['lpt0.log', '_lpt0.log.md'],
    ['COM\u00B9', '_COM\u00B9.md'],
    ['lpt\u00B2', '_lpt\u00B2.md'],
    ['Com\u00B3.txt', '_Com\u00B3.txt.md'],
    ['CONIN$', '_CONIN$.md'],
    ['conout$.md', '_conout$.md'],
    ['CONSOLE', 'CONSOLE.md'],
    ['COM10', 'COM10.md'],
    ['NULL', 'NULL.md'],
  ]

  for (const [title, expected] of table) assert.equal(safeDeliverableName(title), expected, title)
  assert.equal(safeFolderPath('con.d/Lpt3/CONIN$'), '_con.d/_Lpt3/_CONIN$')
})

test('names keep whole characters inside 120 characters and 255 UTF-8 bytes', () => {
  const table: [string, string, number][] = [
    ['ASCII', 'a'.repeat(300), 120],
    ['accents', 'ç'.repeat(300), 120],
    ['CJK', '中'.repeat(300), 87],
    ['emoji', '😀'.repeat(300), 66],
  ]

  for (const [label, title, chars] of table) {
    const name = safeDeliverableName(title)

    assert.equal(Array.from(name).length, chars, label)
    assert.ok(utf8(name) <= ZIP_LIMITS.maxNameBytes, label)
    assert.equal(name.toWellFormed(), name, label)
    assert.ok(name.endsWith('.md'), label)

    const folder = safeFolderPath(title)

    assert.ok(Array.from(folder).length <= ZIP_LIMITS.maxNameLength, label)
    assert.ok(utf8(folder) <= ZIP_LIMITS.maxNameBytes, label)
    assert.equal(folder.toWellFormed(), folder, label)
  }
  assert.equal(safeDeliverableName(`${'a'.repeat(116)}😀😀`), `${'a'.repeat(116)}😀.md`)
  assert.equal(safeDeliverableName(`${'a'.repeat(116)} .x`), `${'a'.repeat(116)}.md`)
})

test('an empty name uses the translated fallback, itself made safe', () => {
  assert.equal(safeDeliverableName('', 'Sem título'), 'Sem título.md')
  assert.equal(safeFolderPath('..\u0000/a', 'Untitled'), 'Untitled/a')
  assert.equal(safeFileName('', '.zip', 'deliverables'), 'deliverables.zip')
  assert.equal(safeFileName('Loja.ZIP', '.zip'), 'Loja.zip')
  assert.equal(safeFileName('../../Loja: final.zip', '.zip'), 'Loja final.zip')

  const result = buildDeliverablesZip([item({ folder: '..\u0000', title: '?*' })], {
    untitled: 'Sem/título',
  })

  assert.equal(result.ok, true)
  if (result.ok) assert.deepEqual(keysOf(result.bytes), ['Semtítulo/Semtítulo.md'])
})

test('names equal except for case or Unicode form never overwrite each other', () => {
  const result = buildDeliverablesZip([
    item({ title: 'Plano' }),
    item({ title: 'PLANO' }),
    item({ title: 'Relat\u00F3rio' }),
    item({ title: 'Relato\u0301rio' }),
    item({ title: 'Plano-2' }),
    item({ folder: 'Docs', title: 'Nota' }),
    item({ folder: 'docs', title: 'nota' }),
    item({ folder: 'DOCS/Sub', title: 'Nota' }),
  ])

  assert.equal(result.ok, true)
  if (!result.ok) return
  const keys = keysOf(result.bytes)

  assert.deepEqual(keys, [
    'Docs/Nota.md',
    'Docs/Sub/Nota.md',
    'Docs/nota-2.md',
    'PLANO-2.md',
    'Plano-2-2.md',
    'Plano.md',
    'Relatório-2.md',
    'Relatório.md',
  ])
  assert.equal(new Set(keys.map((key) => key.toLowerCase())).size, keys.length)
})

test('a file never takes the name of a folder, in any case', () => {
  const result = buildDeliverablesZip([
    item({ folder: 'Plano.md/Sub', title: 'Nota' }),
    item({ folder: '', title: 'plano.md' }),
    item({ folder: 'Plano.md', title: 'sub' }),
  ])

  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(keysOf(result.bytes), ['Plano.md/Sub/Nota.md', 'Plano.md/sub.md', 'plano-2.md'])
})

test('folders keep exactly three levels, each one cleaned on its own', () => {
  const table: [string, string][] = [
    ['a/b/c', 'a/b/c'],
    ['a/b/c/d/e', 'a/b/c'],
    ['a\\b\\c\\d', 'a/b/c'],
    ['/a/../b/./c/d', 'a/b/c'],
    ['C:/Users/x/y', 'C/Users/x'],
    ['a\uFF0Fb/c', 'ab/c'],
    [' a . / b. /c ', 'a/b/c'],
  ]

  for (const [folder, expected] of table) assert.equal(safeFolderPath(folder), expected, folder)
})

test('the 50 MB limit counts UTF-8 bytes, not characters', () => {
  const half = ZIP_LIMITS.maxBytes / 2
  const atLimit = buildDeliverablesZip([item({ content: 'ç'.repeat(half) })])

  assert.equal(atLimit.ok, true)
  if (atLimit.ok) assert.equal(atLimit.bytesIn, ZIP_LIMITS.maxBytes)

  const above = buildDeliverablesZip([item({ content: 'ç'.repeat(half + 1) })])

  assert.deepEqual(above, {
    ok: false,
    reason: 'too_large',
    bytes: ZIP_LIMITS.maxBytes + 2,
    limit: ZIP_LIMITS.maxBytes,
  })
})

test('read back, every entry stays inside the ZIP and declares its names as UTF-8', () => {
  const hostile = [
    '../../etc/passwd',
    '..\\..\\Windows\\System32',
    '/abs/olute',
    'C:\\boot.ini',
    'D:relative',
    '\\\\server\\share',
    '\uFF0E\uFF0E\uFF0Fescape',
    '\u2025\u2215escape',
    'a\u0000/../b',
    ' .. / .. ',
    'CON/AUX/NUL',
  ]
  const result = buildDeliverablesZip(
    hostile.flatMap((value) => [
      item({ folder: value, title: value }),
      item({ folder: '', title: value }),
    ]),
  )

  assert.equal(result.ok, true)
  if (!result.ok) return
  const keys = Object.keys(unzipSync(result.bytes))

  assert.equal(keys.length, hostile.length * 2)
  for (const key of keys) {
    const parts = key.split('/')

    assert.ok(parts.length <= ZIP_LIMITS.folderDepth + 1, key)
    assert.equal(/[\\:\p{Cc}\p{Cf}]/u.test(key), false, key)
    for (const part of parts) {
      assert.ok(part !== '' && !part.startsWith('.') && !/[. ]$/u.test(part), key)
      assert.equal(/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu.test(part), false, key)
      assert.ok(Array.from(part).length <= ZIP_LIMITS.maxNameLength, key)
      assert.ok(utf8(part) <= ZIP_LIMITS.maxNameBytes, key)
    }
    const resolved = new URL(key, 'file:///out/').pathname

    assert.ok(resolved.startsWith('/out/'), key)
  }

  const accented = buildDeliverablesZip([item({ title: 'Revisão' })])

  assert.equal(accented.ok, true)
  if (accented.ok) assert.equal((accented.bytes[7] ?? 0) & 0x08, 0x08)
})

test('above 50 MB the reason carries the whole total, not where it stopped', () => {
  const part = 30 * 1024 * 1024
  const result = buildDeliverablesZip(
    ['A', 'B', 'C'].map((title) => item({ title, content: 'x'.repeat(part) })),
  )

  assert.deepEqual(result, {
    ok: false,
    reason: 'too_large',
    bytes: part * 3,
    limit: ZIP_LIMITS.maxBytes,
  })
})
