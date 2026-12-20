// What a terminal write runs. The terminal tool types the text and presses Enter once, after
// dropping the line endings it ends with, real or written as `\n` or `\r`. Each write is read
// alone, since what an earlier write or a person left in the shell cannot be known: a write
// that leaves a command open for a later write to finish, or that edits or recalls the line
// with control keys, is refused, because what it would run cannot be shown.
import { CONTROL_KEYS, UNFINISHED_WRITE } from './refusals'
import { READINGS, shellWords } from './shell-words'

export type TerminalWrite = { line: string; refused?: { reason: string; refusal: string } }

/** A control key but a line ending (C0, delete, C1), or a mark that reorders the text shown. */
function control(code: number): boolean {
  if (code === 10 || code === 13) return false

  return (
    code < 32 ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  )
}

const hasControl = (text: string) => {
  for (let at = 0; at < text.length; at += 1) if (control(text.charCodeAt(at))) return true

  return false
}

/** The text without the line endings it ends with, the way the terminal tool sends it. */
function submittedLine(data: string): string {
  let end = data.length

  for (;;) {
    const last = data[end - 1]

    if (last === '\n' || last === '\r') end -= 1
    else if ((last === 'n' || last === 'r') && data[end - 2] === '\\') end -= 2
    else return data.slice(0, end)
  }
}

export function readWrite(data: string): TerminalWrite {
  const line = submittedLine(data)

  if (hasControl(line))
    return {
      line,
      refused: { reason: 'edits or recalls the line with control keys', refusal: CONTROL_KEYS },
    }
  if (READINGS.some((reading) => shellWords(line, reading).open))
    return {
      line,
      refused: { reason: 'leaves a command open for a later write', refusal: UNFINISHED_WRITE },
    }

  return { line }
}
