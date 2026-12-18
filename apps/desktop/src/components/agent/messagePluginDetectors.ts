// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

function isWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  )
}

function matchesAsciiLower(text: string, start: number, lowerLang: string): boolean {
  if (start + lowerLang.length > text.length) return false

  for (let i = 0; i < lowerLang.length; i += 1) {
    let code = text.charCodeAt(start + i)

    if (code >= 65 && code <= 90) code += 32
    if (code !== lowerLang.charCodeAt(i)) return false
  }

  return true
}

function hasNamedFence(markdown: string, marker: '```' | '~~~', lang: string): boolean {
  let idx = markdown.indexOf(marker)

  if (idx === -1) return false
  const markerChar = marker[0]

  while (idx !== -1) {
    let pos = idx + marker.length

    while (pos < markdown.length && markdown[pos] === markerChar) pos += 1
    while (pos < markdown.length && (markdown[pos] === ' ' || markdown[pos] === '\t')) pos += 1
    if (matchesAsciiLower(markdown, pos, lang)) {
      const end = pos + lang.length

      if (end === markdown.length || !isWordChar(markdown.charCodeAt(end))) return true
    }
    idx = markdown.indexOf(marker, pos)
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
