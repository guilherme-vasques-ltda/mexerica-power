// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { deflateSync } from 'node:zlib'

import { extractDocumentText, extractDocumentTextSafe } from './extract'
import { extractPdf } from './pdf'
import { tokenizePdfContent } from './pdf-lexer'
import { DEFAULT_DOC_LIMITS } from './types'

function buildClassicPdf(
  objects: Record<number, Buffer | string>,
  rootNum = 1,
  extraTrailer = '',
): Uint8Array {
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')]
  const offsets = new Map<number, number>()
  const ids = Object.keys(objects)
    .map(Number)
    .sort((a, b) => a - b)
  let pos = parts[0]!.length

  for (const id of ids) {
    offsets.set(id, pos)
    const body = typeof objects[id] === 'string' ? Buffer.from(objects[id], 'latin1') : objects[id]!
    const entry = Buffer.concat([
      Buffer.from(`${String(id)} 0 obj\n`),
      body,
      Buffer.from('\nendobj\n'),
    ])

    parts.push(entry)
    pos += entry.length
  }
  const xrefPos = pos
  const maxId = (ids.at(-1) ?? 0) + 1
  const xrefLines = [`xref\n0 ${String(maxId)}\n0000000000 65535 f \n`]

  for (let i = 1; i < maxId; i++) {
    const off = offsets.get(i)

    xrefLines.push(
      off !== undefined ? `${String(off).padStart(10, '0')} 00000 n \n` : '0000000000 65535 f \n',
    )
  }
  xrefLines.push(
    `trailer\n<< /Size ${String(maxId)} /Root ${String(rootNum)} 0 R ${extraTrailer}>>\nstartxref\n${String(xrefPos)}\n%%EOF\n`,
  )
  parts.push(Buffer.from(xrefLines.join(''), 'latin1'))

  return Buffer.concat(parts)
}

function pdfStreamObj(dictEntries: string, data: Uint8Array, compress = true): Buffer {
  const raw = compress ? deflateSync(data) : data
  const filter = compress ? '/Filter /FlateDecode ' : ''

  return Buffer.concat([
    Buffer.from(`<< ${filter}/Length ${String(raw.length)} ${dictEntries}>>\nstream\n`, 'latin1'),
    raw,
    Buffer.from('\nendstream', 'latin1'),
  ])
}

describe('PDF extraction', () => {
  test('extracts multi-page FlateDecode PDF with WinAnsi + /Differences PT-BR accents', () => {
    const p1 = Buffer.from(
      'BT /F1 12 Tf 72 720 Td (Relat\xF3rio de a\xE7\xE3o e caf\x01) Tj ET',
      'latin1',
    )
    const p2 = Buffer.from('BT /F1 12 Tf (Segunda p\xE1gina) Tj ET', 'latin1')
    const pdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << /Font << /F1 5 0 R >> >> >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
      4: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',
      5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [1 /eacute] >> >>',
      6: pdfStreamObj('', p1),
      7: pdfStreamObj('', p2),
    })
    const res = extractDocumentText(pdf, 'relatorio.pdf')

    expect(res?.status).toBe('ok')
    expect(res?.segments).toHaveLength(2)
    expect(res?.segments[0]?.label).toBe('Page 1')
    expect(res?.segments[0]?.text).toBe('Relatório de ação e café')
    expect(res?.segments[1]?.text).toBe('Segunda página')
  })

  test('extracts ToUnicode bfchar/bfrange (including surrogate pairs) and Form XObjects', () => {
    const cmap = Buffer.from(
      `/CIDInit /ProcSet findresource begin
begincodespacerange
<0001> <00FF>
endcodespacerange
beginbfchar
<0001> <004F>
<0002> <D83DDE00>
endbfchar
beginbfrange
<0010> <0011> <006B>
endbfrange
endcmap`,
      'latin1',
    )
    const content = Buffer.from('BT /F1 12 Tf <000100100002> Tj ET /Fm1 Do', 'latin1')
    const form = Buffer.from('BT /F1 10 Tf <00010011> Tj ET', 'latin1')
    const pdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> /XObject << /Fm1 7 0 R >> >> /Contents 6 0 R >>',
      4: '<< /Type /Font /Subtype /Type0 /Encoding /Identity-H /ToUnicode 5 0 R >>',
      5: pdfStreamObj('', cmap),
      6: pdfStreamObj('', content),
      7: pdfStreamObj('/Type /XObject /Subtype /Form ', form),
    })
    const res = extractDocumentText(pdf, 'tounicode.pdf')

    expect(res?.status).toBe('ok')
    expect(res?.segments[0]?.text).toContain('Ok😀')
    expect(res?.segments[0]?.text).toContain('Ol')
  })

  test('extracts UCS-2 CJK encoding and normalizes Kangxi radicals', () => {
    // '一' = U+4E00, Kangxi '⼀' = U+2F00 -> normalized to '一'
    const utf16Bytes = Uint8Array.from([0x2f, 0x00, 0x4e, 0x2d]) // ⼀中
    const content = Buffer.concat([
      Buffer.from('BT /F1 12 Tf <', 'latin1'),
      Buffer.from(Buffer.from(utf16Bytes).toString('hex'), 'latin1'),
      Buffer.from('> Tj ET', 'latin1'),
    ])
    const pdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      4: '<< /Type /Font /Subtype /Type0 /Encoding /UniGB-UCS2-H >>',
      5: pdfStreamObj('', content),
    })
    const res = extractDocumentText(pdf, 'cjk.pdf')

    expect(res?.status).toBe('ok')
    expect(res?.segments[0]?.text).toBe('一中')
  })

  test('supports /ObjStm and /Type /XRef with PNG Up predictor', () => {
    const obj1 = '<< /Type /Catalog /Pages 2 0 R >>'
    const obj2 = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'
    const obj3 = '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>'
    const body = `${obj1} ${obj2} ${obj3}`
    const header = `1 0 2 ${String(obj1.length + 1)} 3 ${String(obj1.length + obj2.length + 2)} `
    const objStmRaw = Buffer.from(header + body, 'latin1')
    const objStmObj = pdfStreamObj(`/Type /ObjStm /N 3 /First ${String(header.length)} `, objStmRaw)
    const contentObj = pdfStreamObj('', Buffer.from('BT (ObjStm works!) Tj ET', 'latin1'))

    const parts: Buffer[] = [Buffer.from('%PDF-1.5\n')]
    let pos = parts[0]!.length
    const off4 = pos
    const b4 = Buffer.concat([Buffer.from('4 0 obj\n'), contentObj, Buffer.from('\nendobj\n')])

    parts.push(b4)
    pos += b4.length
    const off5 = pos
    const b5 = Buffer.concat([Buffer.from('5 0 obj\n'), objStmObj, Buffer.from('\nendobj\n')])

    parts.push(b5)
    pos += b5.length

    // XRef rows (W = [1 4 1] => 6 bytes/row), PNG Up predictor (filter byte 2 on row, 0 on first row)
    const rows = [
      [0, 0, 0, 0, 0, 255], // obj 0 free
      [2, 0, 0, 0, 5, 0], // obj 1 in ObjStm 5 idx 0
      [2, 0, 0, 0, 5, 1], // obj 2 in ObjStm 5 idx 1
      [2, 0, 0, 0, 5, 2], // obj 3 in ObjStm 5 idx 2
      [1, (off4 >>> 24) & 0xff, (off4 >>> 16) & 0xff, (off4 >>> 8) & 0xff, off4 & 0xff, 0],
      [1, (off5 >>> 24) & 0xff, (off5 >>> 16) & 0xff, (off5 >>> 8) & 0xff, off5 & 0xff, 0],
      [1, (pos >>> 24) & 0xff, (pos >>> 16) & 0xff, (pos >>> 8) & 0xff, pos & 0xff, 0],
    ]
    const pngEncoded: number[] = []
    let prev = [0, 0, 0, 0, 0, 0]

    for (const row of rows) {
      pngEncoded.push(2) // PNG Up filter
      for (let i = 0; i < 6; i++) pngEncoded.push((row[i]! - prev[i]!) & 0xff)
      prev = row
    }
    const xrefStream = pdfStreamObj(
      '/Type /XRef /Size 7 /Root 1 0 R /W [1 4 1] /DecodeParms << /Predictor 12 /Columns 6 >> ',
      Uint8Array.from(pngEncoded),
    )
    const xrefOff = pos

    parts.push(
      Buffer.concat([
        Buffer.from('6 0 obj\n'),
        xrefStream,
        Buffer.from(`\nendobj\nstartxref\n${String(xrefOff)}\n%%EOF\n`),
      ]),
    )
    const res = extractDocumentText(Buffer.concat(parts), 'xref.pdf')

    expect(res?.status).toBe('ok')
    expect(res?.segments[0]?.text).toBe('ObjStm works!')
  })

  test('detects scanned (empty), partially scanned (partial), encrypted, and garbled Type0 PDFs', () => {
    const emptyPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
      4: pdfStreamObj('', Buffer.from('q 100 0 0 100 0 0 cm /Im1 Do Q', 'latin1')),
    })

    expect(extractDocumentText(emptyPdf, 'scan.pdf')?.status).toBe('empty')

    const partialPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
      4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
      5: pdfStreamObj('', Buffer.from('BT (Page one text) Tj ET', 'latin1')),
      6: pdfStreamObj('', Buffer.from('q Q', 'latin1')),
    })
    const partialRes = extractDocumentText(partialPdf, 'mixed.pdf')

    expect(partialRes?.status).toBe('partial')
    expect(partialRes?.note).toContain('2')

    const encryptedPdf = buildClassicPdf(
      {
        1: '<< /Type /Catalog /Pages 2 0 R >>',
        2: '<< /Type /Pages /Kids [] /Count 0 >>',
      },
      1,
      '/Encrypt 99 0 R',
    )

    expect(extractDocumentText(encryptedPdf, 'locked.pdf')?.status).toBe('encrypted')

    const garbledPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      4: '<< /Type /Font /Subtype /Type0 /Encoding /Identity-H >>',
      5: pdfStreamObj('', Buffer.from(`BT /F1 12 Tf <${'0001'.repeat(20)}> Tj ET`, 'latin1')),
    })
    const garbledRes = extractDocumentText(garbledPdf, 'garbled.pdf')

    expect(garbledRes?.status).toBe('garbled')
    expect(garbledRes?.segments).toEqual([])
  })

  test('fails safely on /Pages cycles and oversized FlateDecode streams', () => {
    const cyclePdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Pages /Kids [2 0 R] /Count 1 >>',
    })

    expect(extractDocumentText(cyclePdf, 'cycle.pdf')?.status).toBe('error')

    const bigStream = deflateSync(Buffer.alloc(100_000, 0x41))
    const rawObj = Buffer.concat([
      Buffer.from(
        `<< /Filter /FlateDecode /Length ${String(bigStream.length)} >>\nstream\n`,
        'latin1',
      ),
      bigStream,
      Buffer.from('\nendstream', 'latin1'),
    ])
    const bombPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
      4: rawObj,
    })

    // Verify bounded inflate limit catches stream expansion exceeding pdfMaxStreamBytes
    expect(() => extractPdf(bombPdf, { ...DEFAULT_DOC_LIMITS, pdfMaxStreamBytes: 1024 })).toThrow()
    expect(extractDocumentText(bombPdf, 'ok-small.pdf')?.status).toBe('empty')
  })

  test('halts quickly on malformed xref delimiter or huge xref entry count', () => {
    const delimPdf = Buffer.from('%PDF-1.4\nxref\n<\nstartxref\n9\n%%EOF\n', 'latin1')
    const t0 = Date.now()
    const delimRes = extractDocumentText(delimPdf, 'xref-delim.pdf', { timeoutMs: 2000 })

    expect(delimRes?.status).toBe('error')
    expect(Date.now() - t0).toBeLessThan(1000)

    const hugePdf = Buffer.from(
      '%PDF-1.4\nxref\n0 9999999999\ntrailer << /Size 1 /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
      'latin1',
    )
    const t1 = Date.now()
    const hugeRes = extractDocumentText(hugePdf, 'xref-huge.pdf', { timeoutMs: 2000 })

    expect(hugeRes?.status).toBe('error')
    expect(Date.now() - t1).toBeLessThan(1000)
  })

  test('blocks repeated /Contents amplification and Flate->ASCII85 z-fill bombs cleanly', () => {
    const zInput = Buffer.from('z'.repeat(8000), 'latin1')
    const zFlate = deflateSync(zInput)
    const zObj = Buffer.concat([
      Buffer.from(
        `<< /Filter [/FlateDecode /ASCII85Decode] /Length ${String(zFlate.length)} >>\nstream\n`,
        'latin1',
      ),
      zFlate,
      Buffer.from('\nendstream', 'latin1'),
    ])
    const zPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
      4: zObj,
    })

    // Flate output (8KB) <= 12KB limit, but z-expansion (32KB) exceeds 12KB A85 cap
    expect(() => extractPdf(zPdf, { ...DEFAULT_DOC_LIMITS, pdfMaxStreamBytes: 12_000 })).toThrow(
      'ASCII85Decode',
    )

    const repeatedContent = Buffer.from(`BT (Hello) Tj ET ${' '.repeat(4000)}`, 'latin1')
    const repeatedRefs = Array.from({ length: 20 }, () => '4 0 R').join(' ')
    const repeatedPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: `<< /Type /Page /Parent 2 0 R /Contents [${repeatedRefs}] >>`,
      4: pdfStreamObj('', repeatedContent, true),
    })

    // 4KB stream decoded once via streamCache, then content budget catches 20x repetition
    expect(() =>
      extractPdf(repeatedPdf, { ...DEFAULT_DOC_LIMITS, pdfMaxTotalStreamBytes: 20_000 }),
    ).toThrow('budget exceeded')

    const multiStreamPdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents [4 0 R 5 0 R] >>',
      4: pdfStreamObj('', Buffer.from(`BT (A) Tj ET ${' '.repeat(9000)}`, 'latin1'), true),
      5: pdfStreamObj('', Buffer.from(`BT (B) Tj ET ${' '.repeat(9000)}`, 'latin1'), true),
    })

    expect(() =>
      extractPdf(multiStreamPdf, {
        ...DEFAULT_DOC_LIMITS,
        pdfMaxStreamBytes: 10_000,
        pdfMaxTotalStreamBytes: 15_000,
      }),
    ).toThrow(/budget|size limit/u)
  })

  test('extractDocumentTextSafe runs in a Worker and honors hard deadline without blocking', async () => {
    const pdf = buildClassicPdf({
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
      4: pdfStreamObj('', Buffer.from('BT (Worker extraction ok) Tj ET', 'latin1')),
    })
    const okRes = await extractDocumentTextSafe(pdf, 'worker.pdf', { timeoutMs: 5000 })

    expect(okRes?.status).toBe('ok')
    expect(okRes?.segments[0]?.text).toContain('Worker extraction ok')

    const expiredRes = await extractDocumentTextSafe(pdf, 'expired.pdf', {
      deadlineAt: Date.now() - 10,
    })

    expect(expiredRes?.status).toBe('error')
    expect(expiredRes?.note).toContain('timed out')
  })

  test('rejects fractional /W widths, huge /Type /XRef streams, and excessive content tokens cleanly', () => {
    const buildXrefStreamPdf = (wField: string, size: number, decodedRows: Uint8Array) => {
      const compressed = deflateSync(decodedRows)
      const head = '%PDF-1.4\n'
      const xrefOffset = head.length
      const stm = Buffer.concat([
        Buffer.from(
          `1 0 obj\n<< /Type /XRef /Size ${String(size)} /W ${wField} /Root 2 0 R /Filter /FlateDecode /Length ${String(compressed.length)} >>\nstream\n`,
          'latin1',
        ),
        compressed,
        Buffer.from(`\nendstream\nendobj\nstartxref\n${String(xrefOffset)}\n%%EOF\n`, 'latin1'),
      ])

      return Buffer.concat([Buffer.from(head, 'latin1'), stm])
    }

    const fractionalPdf = buildXrefStreamPdf('[0 0.001 0]', 10, Buffer.alloc(16, 1))

    expect(() => extractPdf(fractionalPdf)).toThrow('Invalid PDF XRef /W widths')

    // 50 KB zero-filled /W [0 1 0] xref stream exceeds maxXrefEntries (~50 KB -> cap) without OOM
    const hugeXrefPdf = buildXrefStreamPdf('[0 1 0]', 20_971_520, Buffer.alloc(50_000, 1))
    const t0 = Date.now()

    expect(() => extractPdf(hugeXrefPdf)).toThrow('xref entry limit exceeded')
    expect(Date.now() - t0).toBeLessThan(1000)

    const tokenBomb = Buffer.from('1 '.repeat(100), 'latin1')

    expect(() => tokenizePdfContent(tokenBomb, undefined, 50)).toThrow('token limit exceeded')
  })
})
