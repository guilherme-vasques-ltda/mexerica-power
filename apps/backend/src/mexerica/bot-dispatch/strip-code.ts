function findLineEnd(text: string, from: number): number {
  const nl = text.indexOf('\n', from)

  return nl === -1 ? text.length : nl
}

function readFenceAtLineStart(
  text: string,
  lineStart: number,
): { char: '`' | '~'; length: number } | null {
  let cursor = lineStart

  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t')) cursor += 1
  const ch = text[cursor]

  if (ch !== '`' && ch !== '~') return null
  let length = 0

  while (cursor + length < text.length && text[cursor + length] === ch) length += 1

  return length >= 3 ? { char: ch, length } : null
}

function isClosingFenceLine(
  text: string,
  lineStart: number,
  lineEnd: number,
  fence: { char: '`' | '~'; length: number },
): boolean {
  let cursor = lineStart

  while (cursor < lineEnd && (text[cursor] === ' ' || text[cursor] === '\t')) cursor += 1
  let run = 0

  while (cursor + run < lineEnd && text[cursor + run] === fence.char) run += 1
  if (run < fence.length) return false
  cursor += run
  while (cursor < lineEnd) {
    const ch = text[cursor]

    if (ch !== ' ' && ch !== '\t' && ch !== '\r') return false
    cursor += 1
  }

  return true
}

type CodeFence = { char: '`' | '~'; length: number }

function processFencedLine(
  text: string,
  lineStart: number,
  lineEnd: number,
  activeFence: CodeFence | null,
): { nextFence: CodeFence | null; chunk: string } {
  const hasNewline = lineEnd < text.length

  if (activeFence) {
    const closed = isClosingFenceLine(text, lineStart, lineEnd, activeFence)

    return { nextFence: closed ? null : activeFence, chunk: hasNewline ? '\n' : '' }
  }
  const opening = readFenceAtLineStart(text, lineStart)

  if (opening) return { nextFence: opening, chunk: hasNewline ? '\n' : '' }

  return {
    nextFence: null,
    chunk: text.slice(lineStart, hasNewline ? lineEnd + 1 : lineEnd),
  }
}

function stripFencedCodeBlocks(text: string): string {
  const out: string[] = []
  let lineStart = 0
  let activeFence: CodeFence | null = null

  while (lineStart < text.length) {
    const lineEnd = findLineEnd(text, lineStart)
    const step = processFencedLine(text, lineStart, lineEnd, activeFence)

    activeFence = step.nextFence
    if (step.chunk) out.push(step.chunk)
    lineStart = lineEnd < text.length ? lineEnd + 1 : text.length
  }

  return out.join('')
}

function stripInlineCodeSpans(text: string): string {
  const out: string[] = []
  let i = 0

  while (i < text.length) {
    if (text[i] !== '`') {
      out.push(text[i] ?? '')
      i += 1
      continue
    }
    let ticks = 0

    while (i + ticks < text.length && text[i + ticks] === '`') ticks += 1
    const delim = '`'.repeat(ticks)
    let searchFrom = i + ticks
    let closingIndex = -1

    while (searchFrom < text.length) {
      const candidate = text.indexOf(delim, searchFrom)

      if (candidate === -1) break
      const beforeIsTick = candidate > 0 && text[candidate - 1] === '`'
      const afterIsTick = candidate + ticks < text.length && text[candidate + ticks] === '`'

      if (!beforeIsTick && !afterIsTick) {
        closingIndex = candidate
        break
      }
      searchFrom = candidate + 1
    }

    if (closingIndex === -1) {
      out.push(delim)
      i += ticks
    } else {
      out.push(' ')
      i = closingIndex + ticks
    }
  }

  return out.join('')
}

/** Remove Markdown fenced code blocks and inline code spans in linear time. */
export function stripMarkdownCode(text: string): string {
  if (!text.includes('`') && !text.includes('~')) return text

  return stripInlineCodeSpans(stripFencedCodeBlocks(text))
}
