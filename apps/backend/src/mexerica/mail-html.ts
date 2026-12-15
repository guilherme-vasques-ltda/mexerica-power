type Anchor = { start: number; end: number; href: string }
type HtmlText = { text: string; anchors: Anchor[]; nodes: number }

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  apos: "'",
  quot: '"',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  hairsp: ' ',
  num: '#',
  colon: ':',
  sol: '/',
  quest: '?',
  equals: '=',
  percnt: '%',
  plus: '+',
  commat: '@',
  period: '.',
  semi: ';',
  lpar: '(',
  rpar: ')',
  tab: '\t',
  newline: '\n',
  zwj: '\u200d',
  zwnj: '\u200c',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
}

export function decodeMailEntities(text: string): string {
  return text.replace(
    /&(?:#(x[\da-f]+|\d+);?|([a-z][a-z\d]{1,12});)/giu,
    (raw, numeric?: string, named?: string) => {
      if (numeric === undefined) {
        const name = named?.toLowerCase() ?? ''

        return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : raw
      }
      const hex = numeric[0]?.toLowerCase() === 'x'
      const point = Number.parseInt(hex ? numeric.slice(1) : numeric, hex ? 16 : 10)

      return point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)
        ? '�'
        : String.fromCodePoint(point)
    },
  )
}

const INVISIBLE =
  'head, title, meta, link, script, style, template, noscript, iframe, object, svg, form, input, img, picture, embed, audio, video, canvas, [hidden]'
const BLOCKS = new Set(
  'address article aside blockquote dd div dl dt footer h1 h2 h3 h4 h5 h6 header hr li main ol p pre section table tbody td th tr ul'.split(
    ' ',
  ),
)

function hiddenStyle(style: string): boolean {
  const chunks: string[] = []
  let cursor = 0

  for (let start = style.indexOf('/*'); start >= 0; start = style.indexOf('/*', cursor)) {
    chunks.push(style.slice(cursor, start))
    const end = style.indexOf('*/', start + 2)

    if (end < 0) return true
    cursor = end + 2
  }
  chunks.push(style.slice(cursor))

  return chunks
    .join('')
    .split(';')
    .some((part) => {
      const rule = part
        .trim()
        .replace(/!\s*important$/iu, '')
        .trimEnd()

      return (
        /^display\s*:\s*none$/iu.test(rule) || /^visibility\s*:\s*(?:hidden|collapse)$/iu.test(rule)
      )
    })
}

export function looksLikeMailHtml(value: string): boolean {
  return (
    /<\/?(?:html|head|body|div|p|br|span|b|strong|a|table|script|style|img|form)(?=[\s/>])/iu.test(
      value,
    ) || value.includes('<!--')
  )
}

/** Joins text chunks before entity decoding so split inline text stays together. */
export function mailHtml(value: string): HtmlText | undefined {
  let nodes = 0
  const visible = new HTMLRewriter()
    .on('*', {
      element: () => {
        nodes++
      },
    })
    .on(INVISIBLE, {
      element: (element) => {
        element.remove()
      },
    })
    .on('[style], [aria-hidden]', {
      element(element) {
        const style = element.getAttribute('style') ?? ''
        const aria = element.getAttribute('aria-hidden')?.trim().toLowerCase()

        if (aria === 'true' || hiddenStyle(style)) element.remove()
      },
    })
    .onDocument({
      comments: (comment) => {
        comment.remove()
      },
    })
    .transform(value)
  const chunks: string[] = []
  const anchors: Anchor[] = []
  let length = 0

  const append = (chunk: string) => {
    chunks.push(chunk)
    length += chunk.length
  }

  new HTMLRewriter()
    .on('*', {
      element(element) {
        if (element.tagName === 'br') append('\n')
        if (BLOCKS.has(element.tagName)) {
          append('\n')
          element.onEndTag(() => {
            append('\n')
          })
        }
        const href = element.tagName === 'a' ? element.getAttribute('href') : null

        if (href === null) return
        const anchor = { start: length, end: -1, href: decodeMailEntities(href) }

        anchors.push(anchor)
        element.onEndTag(() => {
          anchor.end = length
        })
      },
    })
    .onDocument({
      text: (chunk) => {
        append(chunk.text)
      },
    })
    .transform(visible)
  const text = chunks.join('')

  if (
    (!nodes && !text.trim() && value.trim()) ||
    anchors.some((anchor) => anchor.end < anchor.start)
  ) {
    return undefined
  }

  return { text, anchors, nodes }
}
