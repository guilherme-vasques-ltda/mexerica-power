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
  NonBreakingSpace: ' ',
  iexcl: '¡',
  cent: '¢',
  pound: '£',
  curren: '¤',
  yen: '¥',
  brvbar: '¦',
  sect: '§',
  Dot: '¨',
  DoubleDot: '¨',
  die: '¨',
  uml: '¨',
  COPY: '©',
  copy: '©',
  ordf: 'ª',
  laquo: '«',
  not: '¬',
  shy: '­',
  REG: '®',
  circledR: '®',
  reg: '®',
  macr: '¯',
  strns: '¯',
  deg: '°',
  PlusMinus: '±',
  plusmn: '±',
  pm: '±',
  sup2: '²',
  sup3: '³',
  DiacriticalAcute: '´',
  acute: '´',
  micro: 'µ',
  para: '¶',
  CenterDot: '·',
  centerdot: '·',
  middot: '·',
  Cedilla: '¸',
  cedil: '¸',
  sup1: '¹',
  ordm: 'º',
  raquo: '»',
  frac14: '¼',
  frac12: '½',
  half: '½',
  frac34: '¾',
  iquest: '¿',
  Agrave: 'À',
  Aacute: 'Á',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Aring: 'Å',
  angst: 'Å',
  AElig: 'Æ',
  Ccedil: 'Ç',
  Egrave: 'È',
  Eacute: 'É',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Igrave: 'Ì',
  Iacute: 'Í',
  Icirc: 'Î',
  Iuml: 'Ï',
  ETH: 'Ð',
  Ntilde: 'Ñ',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  times: '×',
  Oslash: 'Ø',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Ucirc: 'Û',
  Uuml: 'Ü',
  Yacute: 'Ý',
  THORN: 'Þ',
  szlig: 'ß',
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  aring: 'å',
  aelig: 'æ',
  ccedil: 'ç',
  egrave: 'è',
  eacute: 'é',
  ecirc: 'ê',
  euml: 'ë',
  igrave: 'ì',
  iacute: 'í',
  icirc: 'î',
  iuml: 'ï',
  eth: 'ð',
  ntilde: 'ñ',
  ograve: 'ò',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  div: '÷',
  divide: '÷',
  oslash: 'ø',
  ugrave: 'ù',
  uacute: 'ú',
  ucirc: 'û',
  uuml: 'ü',
  yacute: 'ý',
  thorn: 'þ',
  yuml: 'ÿ',
  euro: '€',
}

export function decodeMailEntities(text: string): string {
  return text.replace(
    /&(?:#(x[\da-f]+|\d+);?|([a-z][a-z\d]{1,31});)/giu,
    (raw, numeric?: string, named?: string) => {
      if (numeric === undefined) {
        if (!named) return raw
        if (Object.hasOwn(ENTITIES, named)) return ENTITIES[named] ?? raw
        const lower = named.toLowerCase()

        return Object.hasOwn(ENTITIES, lower) ? (ENTITIES[lower] ?? raw) : raw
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
