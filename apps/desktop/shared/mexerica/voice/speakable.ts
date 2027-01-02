// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a voice reads of a written answer: no code, links or marks.

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/u

/** A fenced block, from its opening line to the matching closing line or the end of the text, becomes one empty line. */
function withoutFencedCode(text: string): string {
  const lines = text.split('\n')
  const kept: string[] = []
  let marker: string | null = null

  lines.forEach((line, index) => {
    if (marker === null) {
      const open = index < lines.length - 1 ? FENCE_OPEN.exec(line) : null

      if (open) {
        marker = open[1]
        kept.push('')
      } else {
        kept.push(line)
      }

      return
    }
    const rest = line.replace(/^ {0,3}/u, '')

    if (rest.startsWith(marker) && /^[`~]*[ \t]*$/u.test(rest.slice(marker.length))) marker = null
  })

  return kept.join('\n')
}

/** Markdown reduced to what is worth hearing: no code blocks, links read by their text. */
export function speakableText(markdown: string): string {
  return withoutFencedCode(markdown.replace(/^(?: {0,3}> ?)+/gmu, ''))
    .replace(/(^|\n[ \t]*\n)(?:(?: {4}|\t)[^\n]*(?:\n|$))+/gu, '$1')
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/`([^`]*)`/gu, '$1')
    .replace(/!\[[^\]\n]{0,300}\]\([^)\s]{0,2000}\)/gu, ' ')
    .replace(/\[([^\]\n]{0,300})\]\([^)\s]{0,2000}\)/gu, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gmu, '')
    .replace(/(?:[*_]|~~){1,3}((?:[^*_~]|(?<!~)~(?!~))+)(?:[*_]|~~){1,3}/gu, '$1')
    .replace(/\|/gu, ' ')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\n{2,}/gu, '\n')
    .trim()
}
