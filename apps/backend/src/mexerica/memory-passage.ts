// Only for search previews. Keep every distinct sentence in order, including
// exceptions. Never normalize whitespace, punctuation or case when comparing.
const markup = /[`{}<>[\]=|]|~~~|\/\/|\/\*|^[ \t]*#/mu
const list = /^[ \t]*(?:[-+*•‣▪◦–—]|\(?\d+[.)]|[a-z][.)])\s/imu
const indentation = /^(?:\t| {4})/mu
const code = /^[ \t]*(?:(?:select|def|function|import|export|return|const|var|let)\s|[\w.]+\()/imu

export function memoryPassage(text: string) {
  if (
    text.length < 300 ||
    text.length > 64_000 ||
    markup.test(text) ||
    list.test(text) ||
    indentation.test(text) ||
    code.test(text)
  )
    return { text }

  // The splitter attaches the separator to the next sentence. Supply one ordinary
  // space at byte zero only, so "A. A." has the same boundaries without trimming.
  const prefix = /^\S/u.test(text) ? ' ' : ''
  const sentences = (prefix + text).split(/(?<=[.!?。！？])(?=\s)/u)

  if (sentences.length < 2 || sentences.length > 512) return { text }
  const out: string[] = []
  let removed = 0

  for (let i = 0; i < sentences.length;) {
    let consumed = 1

    for (let width = 1; width <= 6 && i + width * 2 <= sentences.length; width++) {
      const block = sentences.slice(i, i + width)
      const same = (offset: number) =>
        block.every((sentence, j) => sentence === sentences[offset + j])
      let copies = 1

      while (same(i + copies * width)) copies++
      if (copies === 1) continue
      const passage = block.join('')

      if (
        block.every((sentence) => sentence.length < 32) ||
        passage.length < 64 ||
        passage.length * (copies - 1) < 120
      )
        continue
      out.push(passage, ` [×${copies}]`)
      consumed = width * copies
      removed += copies - 1
      break
    }
    if (consumed === 1) out.push(sentences[i]!)
    i += consumed
  }

  return removed
    ? { text: out.join('').slice(prefix.length), repetitionsFolded: removed }
    : { text }
}
