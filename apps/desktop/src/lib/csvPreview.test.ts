import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodeCsv, isCsvFile, readCsvSheet } from './csvPreview.ts'
import { runtimeFilePreview } from './runtimeFileLink.ts'

// The byte shapes each program saves. All the data is invented.
type Encoding = 'utf8' | 'bom' | '1252' | 'utf16' | 'mac'

const CP1252: Record<string, number> = { '€': 0x80, '“': 0x93, '”': 0x94, '–': 0x96 }
const MAC: Record<string, number> = { á: 0x87, ã: 0x8b, ç: 0x8d, é: 0x8e, ê: 0x90, ó: 0x97 }

function encode(text: string, encoding: Encoding): Uint8Array {
  if (encoding === 'utf8') return new TextEncoder().encode(text)
  if (encoding === 'bom') return new TextEncoder().encode(`\uFEFF${text}`)
  if (encoding === 'utf16') return new Uint8Array(Buffer.from(`\uFEFF${text}`, 'utf16le'))
  const table = encoding === 'mac' ? MAC : CP1252

  return Uint8Array.from(text, (c) => table[c] ?? c.charCodeAt(0))
}

const people = [
  ['Nome', 'Cidade', 'Preço'],
  ['João', 'São Paulo', '1,50'],
  ['Inês', 'Maceió', '-1.234,56'],
]
const join = (rows: string[][], mark: string, end: string) =>
  rows.map((row) => row.join(mark)).join(end) + end
const english = [
  ['Name', 'City', 'Price'],
  ['Ann', 'Boston', '1.50'],
]

const files: [string, Encoding, string, string[][]][] = [
  ['excel-pt-ansi.csv', '1252', join(people, ';', '\r\n'), people],
  ['excel-pt-utf8.csv', 'bom', join(people, ';', '\r\n'), people],
  ['excel-pt-unicode.csv', 'utf16', join(people, '\t', '\r\n'), people],
  ['excel-pt-mac.csv', 'mac', join(people, ';', '\r'), people],
  ['excel-sep-hint.csv', '1252', `sep=;\r\n${join(people, ';', '\r\n')}`, people],
  [
    'excel-pt-quotes.csv',
    '1252',
    'Item;Descrição\r\n1;"Cabo ""USB""; 2 m"\r\n2;“Promoção” – €5\r\n',
    [
      ['Item', 'Descrição'],
      ['1', 'Cabo "USB"; 2 m'],
      ['2', '“Promoção” – €5'],
    ],
  ],
  [
    'excel-pt-multiline.csv',
    '1252',
    'Nome;Endereço\r\nAna;"Rua A\nApto 2"\r\nBia;"Rua B"\r\n',
    [
      ['Nome', 'Endereço'],
      ['Ana', 'Rua A\nApto 2'],
      ['Bia', 'Rua B'],
    ],
  ],
  [
    'excel-pt-comma-in-header.csv',
    '1252',
    'Nome;Valor (R$, líquido)\r\nAna;1,50\r\nBia;2,00\r\n',
    [
      ['Nome', 'Valor (R$, líquido)'],
      ['Ana', '1,50'],
      ['Bia', '2,00'],
    ],
  ],
  ['excel-pt-one-column.csv', '1252', 'Preço\r\n1,50\r\n2,30\r\n', [['Preço'], ['1,50'], ['2,30']]],
  [
    'excel-pt-title-and-blanks.csv',
    '1252',
    'Relatório;;\r\n;;\r\nMês;Total;\r\nMarço;10,5;\r\n',
    [
      ['Relatório', '', ''],
      ['', '', ''],
      ['Mês', 'Total', ''],
      ['Março', '10,5', ''],
    ],
  ],
  [
    'excel-pt-codes.csv',
    'bom',
    'CEP;Conta;Data\r\n01310-100;000123;01/02/2026\r\n',
    [
      ['CEP', 'Conta', 'Data'],
      ['01310-100', '000123', '01/02/2026'],
    ],
  ],
  ['excel-en.csv', '1252', join(english, ',', '\r\n'), english],
  ['excel-en-utf8.csv', 'bom', join(english, ',', '\r\n'), english],
  [
    'sheets.csv',
    'utf8',
    'Nome,Preço,Nota\r\nJoão,"1,50","a; b; c"\r\nInês,"2,00",\r\n'.trimEnd(),
    [
      ['Nome', 'Preço', 'Nota'],
      ['João', '1,50', 'a; b; c'],
      ['Inês', '2,00', ''],
    ],
  ],
  ['sheets-en.csv', 'utf8', join(english, ',', '\r\n').trimEnd(), english],
  ['sheets.tsv', 'utf8', join(people, '\t', '\r\n'), people],
  ['libreoffice-pt.csv', 'utf8', join(people, ';', '\n'), people],
  ['libreoffice-1252.csv', '1252', join(people, ';', '\n'), people],
  [
    'libreoffice-quoted.csv',
    'utf8',
    '"Nome","Obs"\n"Zé","linha 1\nlinha 2, fim"\n',
    [
      ['Nome', 'Obs'],
      ['Zé', 'linha 1\nlinha 2, fim'],
    ],
  ],
  [
    'libreoffice-tab.tsv',
    'utf8',
    'Código\tValores; vários\n7\t1,5; 2,5\n',
    [
      ['Código', 'Valores; vários'],
      ['7', '1,5; 2,5'],
    ],
  ],
]

test('twenty saved tables open with their columns, accents and values', () => {
  assert.equal(files.length, 20)
  for (const [name, encoding, text, rows] of files) {
    const bytes = encode(text, encoding)
    const before = bytes.slice()
    const decoded = decodeCsv(bytes)

    assert.ok(decoded !== null, name)
    assert.deepEqual(readCsvSheet(decoded, name).rows, rows, name)
    assert.deepEqual(bytes, before, name)
    // The same file opened from an agent's workspace.
    const data = Buffer.from(bytes).toString('base64')

    assert.deepEqual(runtimeFilePreview({ name, size: bytes.length, data }), { text: decoded })
  }
})

test('a long table keeps its separator past the sampled start', () => {
  const sheet = readCsvSheet(`a;b\n${'1,5;2\n'.repeat(20_000)}`, 'long.csv')

  assert.equal(sheet.columns, 2)
  assert.equal(sheet.rows.length, 20_001)
})

test('what is not a table of a readable size is refused', () => {
  assert.equal(decodeCsv(new Uint8Array([80, 75, 3, 4, 0, 0])), null)
  assert.throws(() => readCsvSheet('a\n'.repeat(100_001), 'rows.csv'))
  assert.throws(() => readCsvSheet(`${'a;'.repeat(300)}\n`, 'columns.csv'))
  assert.equal(isCsvFile('vendas.CSV '), true)
  assert.equal(isCsvFile('vendas.txt'), false)
})

test('only CSV and TSV gain the code page fallback', () => {
  const data = Buffer.from([0x4a, 0x6f, 0xe3, 0x6f]).toString('base64')

  assert.equal(runtimeFilePreview({ name: 'notes.txt', size: 4, data }), null)
})
