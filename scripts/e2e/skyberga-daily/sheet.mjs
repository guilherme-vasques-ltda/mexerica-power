// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The smallest spreadsheet a program opens, and how to read one back.
import { crc32, inflateRawSync } from 'node:zlib'

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const OFFICE = 'http://schemas.openxmlformats.org'

function zip(files) {
  const parts = []
  const index = []
  let at = 0

  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text)
    const title = Buffer.from(name)
    const common = Buffer.alloc(26)

    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(0x5a21, 8)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(title.length, 22)
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, title, data])
    const entry = Buffer.alloc(16)

    entry.writeUInt32LE(at, 12)
    index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), common, entry.subarray(2), title]))
    parts.push(local)
    at += local.length
  }
  const end = Buffer.alloc(18)

  end.writeUInt16LE(index.length, 4)
  end.writeUInt16LE(index.length, 6)
  end.writeUInt32LE(Buffer.concat(index).length, 8)
  end.writeUInt32LE(at, 12)

  return Buffer.concat([...parts, ...index, Buffer.from('PK\x05\x06'), end])
}

function unzip(data) {
  const files = {}
  let at = data.readUInt32LE(data.lastIndexOf('PK\x05\x06') + 16)

  while (data.toString('latin1', at, at + 4) === 'PK\x01\x02') {
    const [method, size, title, extra, note, start] = [
      data.readUInt16LE(at + 10),
      data.readUInt32LE(at + 20),
      data.readUInt16LE(at + 28),
      data.readUInt16LE(at + 30),
      data.readUInt16LE(at + 32),
      data.readUInt32LE(at + 42),
    ]
    const from = start + 30 + data.readUInt16LE(start + 26) + data.readUInt16LE(start + 28)
    const body = data.subarray(from, from + size)

    files[data.toString('utf8', at + 46, at + 46 + title)] = (
      method ? inflateRawSync(body) : body
    ).toString('utf8')
    at += 46 + title + extra + note
  }

  return files
}

/** Rows of a label and an amount, and a last row that adds them up. */
export function sheetOf(rows) {
  const text = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
  const lines = rows.map(
    ([label, amount], index) =>
      `<row r="${String(index + 2)}">${text(`A${String(index + 2)}`, label)}<c r="B${String(index + 2)}"><v>${String(amount)}</v></c></row>`,
  )
  const last = String(rows.length + 2)
  const sum = rows.reduce((all, [, amount]) => all + amount, 0)

  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${OFFICE}/spreadsheetml/2006/main" xmlns:r="${OFFICE}/officeDocument/2006/relationships"><sheets><sheet name="Gastos" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="${OFFICE}/spreadsheetml/2006/main"><sheetData><row r="1">${text('A1', 'Conta')}${text('B1', 'Valor')}</row>${lines.join('')}<row r="${last}">${text(`A${last}`, 'Total')}<c r="B${last}"><f>SUM(B2:B${String(rows.length + 1)})</f><v>${String(sum)}</v></c></row></sheetData></worksheet>`,
  })
}

const plain = (xml) =>
  [...xml.matchAll(/<t[^>]*>([^<]*)<\/t>/g)]
    .map(([, text]) => text)
    .join('')
    .replaceAll('&amp;', '&')

/** `{ A2: 'Luz', B2: '120', B5: '=SUM(B2:B4)' }` of the first sheet. Empty when it is no spreadsheet. */
export function cellsOf(base64) {
  try {
    const files = unzip(Buffer.from(base64, 'base64'))
    const shared = [
      ...(files['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g),
    ].map(([, inner = '']) => plain(inner))

    return Object.fromEntries(
      [
        ...files['xl/worksheets/sheet1.xml'].matchAll(
          /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
        ),
      ].flatMap(([, ref, attributes, inner = '']) => {
        const sum = /<f[^>]*>([^<]*)<\/f>/.exec(inner)?.[1]
        const value = /<v>([^<]*)<\/v>/.exec(inner)?.[1]

        if (sum) return [[ref, `=${sum}`]]
        if (attributes.includes('t="inlineStr"')) return [[ref, plain(inner)]]
        if (value === undefined) return []

        return [[ref, attributes.includes('t="s"') ? shared[Number(value)] : value]]
      }),
    )
  } catch {
    return {}
  }
}
