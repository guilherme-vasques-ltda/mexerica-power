// An automatic preview should lead with the respondent's words. Never rewrite a selection.
export function replyPreview(body) {
  const lines = []
  let fence
  for (const line of body.split(/\r?\n/u)) {
    if (!fence && /^ {0,3}>/u.test(line)) continue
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
