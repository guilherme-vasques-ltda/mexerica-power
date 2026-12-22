export type MarkdownLine = { start: number; text: string; code: boolean }

const FENCE = /^ {0,3}(`{3,}|~{3,})/u
const HEADING = /^( {0,3})(#{1,6})(?=[ \t]|$)/u
const MAX_LEVEL = 6

/** Each line with its offset, and whether it is part of a fenced code block, fences included. */
export function markdownLines(text: string): MarkdownLine[] {
  const lines: MarkdownLine[] = []
  let fence: string | null = null
  let start = 0

  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/u, '')
    const [opening = '', marks] = FENCE.exec(line) ?? []
    const info = line.slice(opening.length)
    const wasOpen = fence !== null

    if (fence === null) {
      if (marks && !(marks.startsWith('`') && info.includes('`'))) fence = marks
    } else if (marks?.startsWith(fence) && !info.trim()) fence = null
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
