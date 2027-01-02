import { parseTable } from '../../../../packages/code-detect/src/nodes.ts'

import type { XlsxSheet } from './xlsxXml.ts'

const MAX_ROWS = 100_000
const MAX_COLUMNS = 256
// Enough of a file to tell what sets its values apart.
const SAMPLE = 20_000
// Semicolon first: a comma in "1,50" must not win a tie against it.
const SEPARATORS = [';', '\t', ',']

export function isCsvFile(name: string): boolean {
  return /\.(csv|tsv)$/i.test(name.trim())
}

/** The text of a saved table, in whichever encoding it came; null when it is not text. */
export function decodeCsv(bytes: Uint8Array): string | null {
  const wide = bytes[0] === 0xff ? 'utf-16le' : bytes[0] === 0xfe ? 'utf-16be' : null

  if (wide && (bytes[1] === 0xfe || bytes[1] === 0xff)) return new TextDecoder(wide).decode(bytes)
  if (bytes.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Excel saves plain CSV in the Windows code page; on a Mac, with lone CR
    // line ends, in Mac Roman.
    const mac = bytes.includes(13) && !bytes.includes(10)

    return new TextDecoder(mac ? 'macintosh' : 'windows-1252').decode(bytes)
  }
}

/** The mark that splits the first line and most of the lines after it the same way. */
function separatorOf(source: string): string {
  // A first line with none of them heads one column, where "1,50" stays whole.
  let best = '\t'
  let bestScore = 0

  for (const mark of SEPARATORS) {
    const rows = parseTable(source.slice(0, SAMPLE), mark)

    // The sample may end in the middle of a line.
    if (source.length > SAMPLE && rows.length > 1) rows.pop()
    const columns = rows[0]?.length ?? 0

    if (columns < 2) continue
    const score = rows.filter((row) => row.length === columns).length / rows.length

    if (score > bestScore) [best, bestScore] = [mark, score]
  }

  return best
}

/** A CSV or TSV as one read-only sheet. Every value stays the text written in the file. */
export function readCsvSheet(source: string, name: string): XlsxSheet {
  // Excel's own hint line, which it does not show as a row.
  const hint = /^sep=([^\r\n])(\r\n|\r|\n|$)/i.exec(source)
  let text = hint ? source.slice(hint[0].length) : source

  if (!text.includes('\n')) text = text.replaceAll('\r', '\n')
  const tab = /\.tsv$/i.test(name.trim()) ? '\t' : undefined
  const rows = parseTable(text, hint?.[1] ?? tab ?? separatorOf(text))
  const columns = rows.reduce((most, row) => Math.max(most, row.length), 0)

  if (rows.length > MAX_ROWS || columns > MAX_COLUMNS) throw new Error('CSV size limit')

  return { name, rows, columns }
}
