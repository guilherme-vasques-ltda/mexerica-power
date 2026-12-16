// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { zipSync } from 'fflate'

import {
  detectGarbledText,
  normalizeCjkRadicals,
  normalizeExtractedText,
  sniffDocumentKind,
} from './index'

describe('sniffDocumentKind', () => {
  test('detects PDF, legacy OLE2, and OOXML office formats by magic bytes and ZIP directory', () => {
    expect(sniffDocumentKind(Buffer.from('%PDF-1.7\n'), 'report.pdf')).toBe('pdf')
    expect(
      sniffDocumentKind(
        Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]),
        'old.doc',
      ),
    ).toBe('legacy')

    const docxZip = zipSync({ 'word/document.xml': Buffer.from('<w:document/>') })
    const xlsxZip = zipSync({ 'xl/workbook.xml': Buffer.from('<workbook/>') })
    const pptxZip = zipSync({ 'ppt/presentation.xml': Buffer.from('<p:presentation/>') })
    const plainZip = zipSync({ 'hello.txt': Buffer.from('hi') })

    expect(sniffDocumentKind(docxZip, 'file.docx')).toBe('docx')
    expect(sniffDocumentKind(xlsxZip, 'file.xlsx')).toBe('xlsx')
    expect(sniffDocumentKind(pptxZip, 'file.pptx')).toBe('pptx')
    expect(sniffDocumentKind(plainZip, 'archive.zip')).toBeNull()
  })

  test('detects CSV, HTML, UTF-8/UTF-16 BOM text and rejects images or binary payloads', () => {
    expect(sniffDocumentKind(Buffer.from('a,b\n1,2\n'), 'data.csv')).toBe('csv')
    expect(
      sniffDocumentKind(Buffer.from('<!doctype html><html><body>Hi</body></html>'), 'p.html'),
    ).toBe('html')

    const utf16le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Olá mundo', 'utf16le')])

    expect(sniffDocumentKind(utf16le, 'notes.txt')).toBe('text')

    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

    expect(sniffDocumentKind(png, 'shot.png', 'image/png')).toBeNull()
    expect(sniffDocumentKind(Uint8Array.from([0x00, 0x01, 0x02, 0x03]), 'blob.bin')).toBeNull()
  })
})

describe('normalizeCjkRadicals & normalizeExtractedText', () => {
  test('normalizes Kangxi radicals and CJK supplement radicals and strips bidi/control chars', () => {
    // ⺅(U+2E85)->亻, ⻔(U+2ED4)->门, ⼀(U+2F00)->一, ⼈(U+2F08)->人, ⻰(U+2EF0)->龙
    expect(normalizeCjkRadicals('\u2F00\u2F08 \u2ED4 \u2EF0')).toBe('一人 门 龙')

    const dirty = 'Hello\u202E\u200B\x07\r\nWorld\uFEFF   \n\n\n\nNext'

    expect(normalizeExtractedText(dirty)).toBe('Hello\nWorld\n\nNext')
  })
})

describe('detectGarbledText', () => {
  test('does not false-positive on Portuguese accented text, English prose, or CJK text', () => {
    expect(
      detectGarbledText(
        'Relatório financeiro de ação e café: R$ 1.250,00 — revisão 100% concluída.',
      ).garbled,
    ).toBe(false)
    expect(
      detectGarbledText('Quarterly revenue grew by 18.4% year-over-year across all segments.')
        .garbled,
    ).toBe(false)
    expect(detectGarbledText('第一季度财务报告显示营业收入增长百分之二十。').garbled).toBe(false)
  })

  test('flags replacement chars and private-use glyph indices as garbled', () => {
    expect(detectGarbledText('Texto \uFFFD\uFFFD\uFFFD\uFFFD\uFFFD corrompido').garbled).toBe(true)
    expect(detectGarbledText('\uE001\uE002\uE003\uE004\uE005\uE006\uE007\uE008').garbled).toBe(true)
  })
})
