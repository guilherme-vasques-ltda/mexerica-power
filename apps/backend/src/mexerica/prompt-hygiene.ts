export type MarkdownLine = { start: number; text: string; code: boolean }

const FENCE = /^( {0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}|~{3,})/u
const FENCE_END = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u
const INDENT = /^[ \t]*/u
const HEADING = /^( {0,3})(#{1,6})(?=[ \t]|$)/u
const MAX_LEVEL = 6

/** Each line with its offset, and whether it is part of a fenced code block, fences included. */
export function markdownLines(text: string): MarkdownLine[] {
  const lines: MarkdownLine[] = []
  let fence: string | null = null
  // How far in the list item that opened the block goes; a line before that is out of both.
  let item = 0
  let start = 0

  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/u, '')
    const flat = line.replace(INDENT, (indent) => indent.replaceAll('\t', '    '))

    if (fence !== null && flat.trim() && flat.slice(0, item).trim()) fence = null
    const wasOpen: boolean = fence !== null

    if (fence === null) {
      const [opening = '', before = '', marks = ''] = FENCE.exec(line) ?? []

      if (marks && !(marks.startsWith('`') && line.slice(opening.length).includes('`'))) {
        fence = marks
        item = before.trim() ? before.length : 0
      }
    } else if (FENCE_END.exec(flat.slice(item))?.[1]?.startsWith(fence)) fence = null
    lines.push({ start, text: raw, code: wasOpen || fence !== null })
    start += raw.length + 1
  }

  return lines
}

/** The level (1 to 6) and title of a Markdown heading line; null for any other line. */
export function headingOf(line: string): { level: number; title: string } | null {
  const [mark, , hashes] = HEADING.exec(line) ?? []

  if (mark === undefined || !hashes) return null
  const title = line.slice(mark.length).trim().replace(/ #+$/u, '')

  return { level: hashes.length, title }
}

/**
 * Text a person or a Bot wrote, with no `# ` title left to compete with the prompt's own
 * sections. The titles under it go down with it, so the text keeps its order. Code blocks, and
 * a text with no `# `, stay as they are.
 */
export function demoteEmbeddedH1(text: string, level = 2): string {
  const lines = markdownLines(text)

  if (!lines.some((line) => !line.code && headingOf(line.text)?.level === 1)) return text

  return lines
    .map((line) =>
      line.code
        ? line.text
        : line.text.replace(HEADING, (_, indent: string, hashes: string) =>
            indent.concat('#'.repeat(Math.min(MAX_LEVEL, hashes.length + level - 1))),
          ),
    )
    .join('\n')
}
