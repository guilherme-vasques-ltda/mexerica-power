// An automatic preview should lead with the respondent's words. Never rewrite a selection.
export function replyPreview(body) {
  const lines = []
  let quotedParagraph = false
  let fence
  for (const line of body.split(/\r?\n/u)) {
    if (!fence) {
      const quote = /^ {0,3}>[ \t]?(.*)$/u.exec(line)
      if (quote) {
        quotedParagraph = Boolean(quote[1].trim()) && !startsBlock(quote[1])
        continue
      }
      // Markdown allows ordinary lines to continue a quoted paragraph without another >.
      if (quotedParagraph && line.trim() && !startsBlock(line)) continue
      quotedParagraph = false
    }
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined
    }
    lines.push(line)
  }
  return Array.from(lines.join('\n').trim() || body.trim())
    .slice(0, 200)
    .join('')
}

function startsBlock(line) {
  return /^ {0,3}(?:#{1,6}(?:\s|$)|```|~~~|(?:[-+*]|1[.)])\s|(?:-\s*){3,}$|(?:\*\s*){3,}$|(?:_\s*){3,}$)/u.test(
    line,
  )
}
