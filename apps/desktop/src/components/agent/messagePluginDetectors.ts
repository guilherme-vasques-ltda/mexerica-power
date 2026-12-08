// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

function isWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  )
}

function hasNamedFence(markdown: string, marker: '```' | '~~~', lang: string): boolean {
  const lower = markdown.toLowerCase()
  const markerChar = marker[0]
  let idx = lower.indexOf(marker)

  while (idx !== -1) {
    let pos = idx + marker.length

    while (pos < lower.length && lower[pos] === markerChar) pos += 1
    while (pos < lower.length && (lower[pos] === ' ' || lower[pos] === '\t')) pos += 1
    if (lower.startsWith(lang, pos)) {
      const end = pos + lang.length

      if (end === lower.length || !isWordChar(lower.charCodeAt(end))) return true
    }
    idx = lower.indexOf(marker, pos)
  }

  return false
}

export function hasCodeFence(markdown: string): boolean {
  return markdown.includes('```') || markdown.includes('~~~')
}

export function hasMathBlock(markdown: string): boolean {
  return markdown.includes('$$')
}

export function hasMermaidFence(markdown: string): boolean {
  return hasNamedFence(markdown, '```', 'mermaid') || hasNamedFence(markdown, '~~~', 'mermaid')
}
