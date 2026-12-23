import { deflateSync } from 'node:zlib'

/** A small PDF with one line of text per page; an empty line makes a page without text, as a scan. */
export function makePdf(pages: readonly string[], content?: Buffer): Uint8Array<ArrayBuffer> {
  const objects: Buffer[] = []
  const add = (body: string | Buffer) => objects.push(Buffer.from(body))
  const kids = pages.map((_, index) => `${String(4 + index * 2)} 0 R`).join(' ')

  add('<< /Type /Catalog /Pages 2 0 R >>')
  add(`<< /Type /Pages /Kids [${kids}] /Count ${String(pages.length)} >>`)
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  for (const [index, line] of pages.entries()) {
    const stream = deflateSync(
      content ?? Buffer.from(line ? `BT /F1 12 Tf 72 700 Td (${line}) Tj ET` : '', 'latin1'),
    )

    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${String(5 + index * 2)} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    )
    add(
      Buffer.concat([
        Buffer.from(`<< /Length ${String(stream.length)} /Filter /FlateDecode >>\nstream\n`),
        stream,
        Buffer.from('\nendstream'),
      ]),
    )
  }
  const parts = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = []
  let at = parts[0]!.length

  for (const [index, body] of objects.entries()) {
    const object = Buffer.concat([
      Buffer.from(`${String(index + 1)} 0 obj\n`),
      body,
      Buffer.from('\nendobj\n'),
    ])

    offsets.push(at)
    at += object.length
    parts.push(object)
  }
  const size = String(objects.length + 1)

  parts.push(
    Buffer.from(
      `xref\n0 ${size}\n0000000000 65535 f \n${offsets
        .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${String(at)}\n%%EOF\n`,
    ),
  )

  return new Uint8Array(Buffer.concat(parts))
}
