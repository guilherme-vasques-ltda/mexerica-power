const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
const INLINE = new Set(
  'a abbr b bdi bdo cite code del dfn em i ins kbd label mark q s samp small span strong sub sup time u var'.split(
    ' ',
  ),
)
const PAGE = new Set('html head body script style svg'.split(' '))
const LAYOUT = new Set(
  'article aside button div fieldset footer form header input label link main meta nav ol section select template textarea ul'.split(
    ' ',
  ),
)
const HTML = new Set([
  ...VOID,
  ...INLINE,
  ...PAGE,
  ...LAYOUT,
  ...'audio blockquote canvas caption center colgroup datalist dd details dialog dl dt figcaption figure font h1 h2 h3 h4 h5 h6 iframe legend li noscript object optgroup option p picture pre progress summary table tbody td tfoot th thead title tr video'.split(
    ' ',
  ),
])
const NAME = /[A-Za-z][\w:.-]*/y
const CODE_ATTRIBUTE = /\s(?:class|id|on[a-z]+|data-[\w-]+|type|name|for|action)\s*=/
// Their text is not markup, and its space counts.
const RAW = new Set(['script', 'style', 'pre', 'textarea'])

export type Markup =
  { end: number; language: 'html' | 'xml' } | { end: number; language?: undefined }

type Tag = { name: string; end: number; close: boolean; alone: boolean; attributes: string }

function readTag(text: string, start: number): Tag | undefined {
  const close = text.charAt(start + 1) === '/'

  NAME.lastIndex = start + (close ? 2 : 1)
  const name = NAME.exec(text)?.[0]

  if (!name) return
  const from = NAME.lastIndex
  let quote = ''

  for (let i = from; i < text.length; i++) {
    const char = text.charAt(i)

    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '<') return
    else if (char === '>') {
      const alone = text.charAt(i - 1) === '/'

      return { name, end: i + 1, close, alone, attributes: text.slice(from, i) }
    }
  }

  return
}

/** After a comment, declaration or CDATA; 0 when `start` opens none, -1 when it never closes. */
function afterDeclaration(text: string, start: number): number {
  for (const [open, close] of [
    ['<!--', '-->'],
    ['<![CDATA[', ']]>'],
    ['<?xml', '?>'],
    ['<!', '>'],
  ] as const) {
    if (!text.startsWith(open, start)) continue
    const at = text.indexOf(close, start)

    return at < 0 ? -1 : at + close.length
  }

  return 0
}

/**
 * Reads the balanced elements from `start`. A language comes back only for what is surely source:
 * the simple HTML a reply may use to lay out its text (details, a table, a centred image) stays as it is.
 */
export function scanMarkup(text: string, start: number): Markup {
  const open: string[] = []
  const names = new Set<string>()
  const declared = /^<(?:\?xml|!doctype)\b/i.exec(text.slice(start, start + 12))
  let count = 0
  let depth = 0
  let marked = false
  let done = -1
  let prose = false
  let at = start

  while (at < text.length) {
    if (open.length === 0 && done >= 0) {
      // Another element may follow, on the next line at most.
      const next = /^[ \t]*\r?\n?[ \t]*(?=<[A-Za-z!])/.exec(text.slice(at, at + 200))

      if (!next) break
      at += next[0].length
    }
    const angle = text.indexOf('<', at)

    if (angle < 0) break
    if (open.length === 0 && text.slice(at, angle).trim()) break
    prose ||= angle - at > 200 || /\*\*|\]\(/.test(text.slice(at, angle))
    const skipped = afterDeclaration(text, angle)

    if (skipped < 0) break
    if (skipped > 0) {
      at = skipped
      continue
    }
    const tag = readTag(text, angle)

    if (!tag) {
      if (open.length === 0) break
      at = angle + 1
      continue
    }
    const name = HTML.has(tag.name.toLowerCase()) ? tag.name.toLowerCase() : tag.name

    at = tag.end
    if (tag.close) {
      if (open.pop() !== name) return { end: Math.max(at, done) }
    } else {
      count++
      names.add(name)
      marked ||= CODE_ATTRIBUTE.test(tag.attributes)
      if (!tag.alone && !VOID.has(name)) {
        open.push(name)
        depth = Math.max(depth, open.length)
        if (RAW.has(name)) {
          const close = text.indexOf('</' + tag.name, at)

          if (close < 0) break
          at = close
        }
      }
    }
    if (open.length === 0) done = at
  }
  if (done < 0 || open.length > 0) return { end: done < 0 ? text.length : done }
  const list = [...names]
  const html = list.filter((name) => HTML.has(name)).length

  if (declared && /xml/i.test(declared[0])) return { end: done, language: 'xml' }
  if (declared || list.some((name) => PAGE.has(name))) return { end: done, language: 'html' }
  // Tags around written text are a reply's own layout.
  if (html === 0 && count >= 3 && depth >= 2 && !prose) return { end: done, language: 'xml' }
  if (html === list.length && count >= 2 && marked && list.some((name) => LAYOUT.has(name)))
    return { end: done, language: 'html' }

  return { end: done }
}

/** Indents markup by adding lines only between two tags that touch, never beside text or inline tags. */
export function indentMarkup(text: string, language: 'html' | 'xml'): string {
  const out: string[] = []
  let depth = 0
  let at = 0
  let last: Tag | undefined

  while (at < text.length) {
    const angle = text.indexOf('<', at)

    if (angle < 0) break
    const skipped = afterDeclaration(text, angle)
    const tag = skipped === 0 ? readTag(text, angle) : undefined

    if (skipped < 0 || (skipped === 0 && !tag)) break
    const name = tag?.name.toLowerCase() ?? ''
    const empty = Boolean(
      tag?.close && last && !last.close && !last.alone && last.name === tag.name,
    )
    const inline =
      language === 'html' && (INLINE.has(name) || INLINE.has(last?.name.toLowerCase() ?? ''))

    if (tag?.close) depth = Math.max(0, depth - 1)
    out.push(text.slice(at, angle))
    if (angle === at && at > 0 && !empty && !inline) out.push('\n' + '  '.repeat(depth))
    at = tag ? tag.end : skipped
    out.push(text.slice(angle, at))
    if (tag && !tag.close && !tag.alone && !(language === 'html' && VOID.has(name))) {
      depth++
      if (language === 'html' && RAW.has(name)) {
        const close = text.indexOf('</' + tag.name, at)

        if (close < 0) break
        out.push(text.slice(at, close))
        at = close
        depth--
        const end = readTag(text, at)

        if (!end) break
        out.push(text.slice(at, end.end))
        at = end.end
        last = end
        continue
      }
    }
    last = tag
  }

  return out.join('') + text.slice(at)
}
