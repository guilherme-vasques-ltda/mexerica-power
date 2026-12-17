// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { zipSync } from 'fflate'

import { extractDocumentText } from './extract'

describe('DOCX extraction', () => {
  test('extracts headings, runs, tabs, tables, and ignores w:del revisions', () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p>
            <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
            <w:r><w:t>Resumo Executivo</w:t></w:r>
          </w:p>
          <w:p>
            <w:r><w:t xml:space="preserve">Valor </w:t></w:r>
            <w:del><w:r><w:delText>antigo</w:delText></w:r></w:del>
            <w:ins><w:r><w:t>atual</w:t><w:tab/><w:t>confirmado</w:t></w:r></w:ins>
          </w:p>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Região</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>Receita</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Brasil</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>R$ 120k</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>`
    const bytes = zipSync({ 'word/document.xml': Buffer.from(docXml) })
    const res = extractDocumentText(bytes, 'plano.docx')

    expect(res).not.toBeNull()
    expect(res?.status).toBe('ok')
    expect(res?.kind).toBe('docx')
    const full = res!.segments.map((s) => s.text).join('\n')

    expect(full).toContain('# Resumo Executivo')
    expect(full).toContain('Valor atual\tconfirmado')
    expect(full).not.toContain('antigo')
    expect(full).toContain('Região | Receita')
    expect(full).toContain('Brasil | R$ 120k')
  })
})

describe('XLSX extraction', () => {
  test('extracts ordered sheets, sharedStrings without rPh, inlineStr, booleans, dates, and sparse cols', () => {
    const workbook = `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <workbookPr date1904="0"/>
      <sheets>
        <sheet name="Vendas" sheetId="1" r:id="rId2"/>
        <sheet name="Resumo" sheetId="2" r:id="rId1"/>
      </sheets>
    </workbook>`
    const rels = `<Relationships>
      <Relationship Id="rId1" Target="worksheets/sheet2.xml"/>
      <Relationship Id="rId2" Target="worksheets/sheet1.xml"/>
    </Relationships>`
    const shared = `<sst>
      <si><t>Cliente</t></si>
      <si><r><t>Ação</t></r><rPh><t>ruby</t></rPh></si>
    </sst>`
    const styles = `<styleSheet>
      <numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
      <cellXfs>
        <xf numFmtId="0"/>
        <xf numFmtId="14"/>
        <xf numFmtId="164"/>
      </cellXfs>
    </styleSheet>`
    const sheet1 = `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="D1" t="inlineStr"><is><t>Data</t></is></c></row>
      <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="b"><v>1</v></c><c r="D2" s="1"><v>45658</v></c></row>
    </sheetData></worksheet>`
    const sheet2 = `<worksheet><sheetData>
      <row r="1"><c r="A1" t="str"><v>OK</v></c></row>
    </sheetData></worksheet>`

    const bytes = zipSync({
      'xl/workbook.xml': Buffer.from(workbook),
      'xl/_rels/workbook.xml.rels': Buffer.from(rels),
      'xl/sharedStrings.xml': Buffer.from(shared),
      'xl/styles.xml': Buffer.from(styles),
      'xl/worksheets/sheet1.xml': Buffer.from(sheet1),
      'xl/worksheets/sheet2.xml': Buffer.from(sheet2),
    })
    const res = extractDocumentText(bytes, 'dados.xlsx')

    expect(res?.status).toBe('ok')
    expect(res?.segments.map((s) => s.label)).toEqual(['Sheet "Vendas"', 'Sheet "Resumo"'])
    expect(res?.segments[0]?.text).toContain('Cliente |  |  | Data')
    expect(res?.segments[0]?.text).toContain('Ação | TRUE |  | 2025-01-01')
    expect(res?.segments[0]?.text).not.toContain('ruby')
    expect(res?.segments[1]?.text).toBe('OK')
  })

  test('splits long sheets repeating the header row across parts', () => {
    const workbook = `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Big" sheetId="1" r:id="rId1"/></sheets></workbook>`
    const rels = `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`
    const rows = ['<row r="1"><c r="A1" t="inlineStr"><is><t>HeaderCol</t></is></c></row>']

    for (let i = 2; i <= 120; i++) {
      rows.push(
        `<row r="${String(i)}"><c r="A${String(i)}" t="inlineStr"><is><t>${'X'.repeat(80)}_${String(i)}</t></is></c></row>`,
      )
    }
    const bytes = zipSync({
      'xl/workbook.xml': Buffer.from(workbook),
      'xl/_rels/workbook.xml.rels': Buffer.from(rels),
      'xl/worksheets/sheet1.xml': Buffer.from(
        `<worksheet><sheetData>${rows.join('')}</sheetData></worksheet>`,
      ),
    })
    const res = extractDocumentText(bytes, 'big.xlsx')

    expect(res?.segments.length).toBeGreaterThan(1)
    expect(res?.segments[0]?.label).toBe('Sheet "Big"')
    expect(res?.segments[1]?.label).toBe('Sheet "Big" (part 2)')
    expect(res?.segments[1]?.text.startsWith('HeaderCol')).toBe(true)
  })
})

describe('PPTX extraction', () => {
  test('orders slides via presentation.xml, extracts graphicFrame tables and speaker notes without placeholders', () => {
    const pres = `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:sldIdLst>
        <p:sldId id="256" r:id="rId2"/>
        <p:sldId id="257" r:id="rId1"/>
      </p:sldIdLst>
    </p:presentation>`
    const presRels = `<Relationships>
      <Relationship Id="rId1" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Target="slides/slide2.xml"/>
    </Relationships>`
    const slide1 = `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Segundo Slide Real</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
    const slide2 = `<p:sld><p:cSld><p:spTree>
      <p:sp><p:txBody><a:p><a:r><a:t>Primeiro Slide Real</a:t></a:r></a:p></p:txBody></p:sp>
      <p:graphicFrame><a:graphic><a:graphicData><a:tbl>
        <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Meta</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>99%</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
      </a:tbl></a:graphicData></a:graphic></p:graphicFrame>
    </p:spTree></p:cSld></p:sld>`
    const slide2Rels = `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`
    const notes1 = `<p:notes><p:cSld><p:spTree>
      <p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody></p:sp>
      <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Nota importante do apresentador</a:t></a:r></a:p></p:txBody></p:sp>
    </p:spTree></p:cSld></p:notes>`

    const bytes = zipSync({
      'ppt/presentation.xml': Buffer.from(pres),
      'ppt/_rels/presentation.xml.rels': Buffer.from(presRels),
      'ppt/slides/slide1.xml': Buffer.from(slide1),
      'ppt/slides/slide2.xml': Buffer.from(slide2),
      'ppt/slides/_rels/slide2.xml.rels': Buffer.from(slide2Rels),
      'ppt/notesSlides/notesSlide1.xml': Buffer.from(notes1),
    })
    const res = extractDocumentText(bytes, 'deck.pptx')

    expect(res?.status).toBe('ok')
    expect(res?.segments).toHaveLength(2)
    expect(res?.segments[0]?.text).toContain('Primeiro Slide Real')
    expect(res?.segments[0]?.text).toContain('Meta | 99%')
    expect(res?.segments[0]?.text).toContain('[Speaker Notes]\nNota importante do apresentador')
    expect(res?.segments[0]?.text).not.toContain('\n1\n')
    expect(res?.segments[1]?.text).toBe('Segundo Slide Real')
  })
})

describe('CSV and HTML extraction', () => {
  test('parses quoted CSV fields with embedded commas and newlines', () => {
    const csv = 'Nome,Obs\n"Silva, João","Linha 1\nLinha 2"\nMaria,Sim\n'
    const res = extractDocumentText(Buffer.from(csv), 'lista.csv')

    expect(res?.status).toBe('ok')
    expect(res?.segments[0]?.text).toContain('Silva, João | Linha 1 Linha 2')
    expect(res?.segments[0]?.text).toContain('Maria | Sim')
  })

  test('strips scripts, styles, comments, and hidden elements from HTML', () => {
    const html = `<!doctype html><html><head><style>.x{}</style><script>alert(1)</script></head>
      <body><!-- secret comment --><h1>Título</h1><div style="display:none">Oculto</div>
      <table><tr><td>A</td><td>B</td></tr></table><p>Caf&eacute;</p></body></html>`
    const res = extractDocumentText(Buffer.from(html), 'page.html')

    expect(res?.status).toBe('ok')
    const text = res!.segments[0]!.text

    expect(text).toContain('Título')
    expect(text).toContain('A | B')
    expect(text).toContain('Café')
    expect(text).not.toContain('alert')
    expect(text).not.toContain('secret comment')
    expect(text).not.toContain('Oculto')
  })

  test('bounds large headers and oversized cells in XLSX and CSV without memory amplification', () => {
    const bigHeader = `H_${'X'.repeat(45_000)}`
    const csvRows = Array.from({ length: 200 }, (_, i) => `val${String(i)},ok`).join('\n')
    const hugeCsv = `${bigHeader},Col2\n${csvRows}`
    const csvRes = extractDocumentText(Buffer.from(hugeCsv), 'big-header.csv', { maxChars: 20_000 })

    expect(csvRes?.status).toBe('partial')
    expect(csvRes!.totalChars).toBeLessThanOrEqual(20_000)
    // Giant header (>500 chars) should appear only once in Section 1, not repeated per section
    expect(csvRes!.segments[0]?.text.length).toBeLessThanOrEqual(32_800)

    const xlsxRows = Array.from(
      { length: 50 },
      (_, r) => `<row r="${String(r + 1)}"><c r="A${String(r + 1)}" t="s"><v>0</v></c></row>`,
    ).join('')
    const xlsxBytes = zipSync({
      '[Content_Types].xml': Buffer.from('<Types/>'),
      'xl/workbook.xml': Buffer.from(
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Big" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': Buffer.from(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/sharedStrings.xml': Buffer.from(`<sst><si><t>${'S'.repeat(40_000)}</t></si></sst>`),
      'xl/worksheets/sheet1.xml': Buffer.from(
        `<worksheet><sheetData>${xlsxRows}</sheetData></worksheet>`,
      ),
    })
    const xlsxRes = extractDocumentText(xlsxBytes, 'big-cell.xlsx', { maxChars: 50_000 })

    expect(xlsxRes?.status).toBe('partial')
    expect(xlsxRes!.totalChars).toBeLessThanOrEqual(50_000)
    expect(xlsxRes!.segments[0]!.text.length).toBeLessThanOrEqual(32_767)

    const manyCsvRows = Array.from({ length: 400 }, (_, i) => `row_${String(i)},a,b`).join('\n')
    const partialCsv = extractDocumentText(Buffer.from(manyCsvRows), 'many-rows.csv', {
      maxChars: 1_500,
    })

    expect(partialCsv?.status).toBe('partial')
    expect(partialCsv?.truncated).toBe(true)
    expect(partialCsv!.totalChars).toBeLessThanOrEqual(1_500)
  })
})
