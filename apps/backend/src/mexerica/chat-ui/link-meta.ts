/**
 * What a link preview reads from a page (MEP-1100): only `og:*`, `twitter:*`, `<title>` and the
 * `description` meta, from the page's head. Text is decoded, stripped of control characters and
 * clamped to the catalog's limits; the image must be an https URL.
 */
export type LinkMeta = { title?: string; description?: string; siteName?: string; image?: string }

const LIMITS = { title: 120, description: 500, siteName: 80, image: 2048 }

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))

      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }

    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

function clean(raw: string | undefined, max: number): string | undefined {
  if (raw === undefined) return undefined
  const text = decodeEntities(raw).replace(
    // eslint-disable-next-line no-control-regex -- control characters are what is removed
    /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g,
    ' ',
  )
  const single = text.replace(/\s+/g, ' ').trim()

  if (!single) return undefined

  return single.length > max ? `${single.slice(0, max - 1).trimEnd()}…` : single
}

const NAME_CHAR = /[a-z:_-]/i
const SPACE = /\s/

/** A tag's attributes, read one character at a time; the first of each name wins. */
function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>()
  let i = tag.search(/\s/)

  while (i >= 0 && i < tag.length) {
    while (i < tag.length && !NAME_CHAR.test(tag[i]!)) i += 1
    const start = i

    while (i < tag.length && NAME_CHAR.test(tag[i]!)) i += 1
    const name = tag.slice(start, i).toLowerCase()

    while (i < tag.length && SPACE.test(tag[i]!)) i += 1
    if (tag[i] !== '=') continue
    i += 1
    while (i < tag.length && SPACE.test(tag[i]!)) i += 1
    const quote = tag[i] === '"' || tag[i] === "'" ? tag[i]! : ''
    let end: number

    if (quote) {
      end = tag.indexOf(quote, i + 1)
      if (end < 0) end = tag.length
      i += 1
    } else {
      end = i
      while (end < tag.length && !SPACE.test(tag[end]!) && tag[end] !== '>') end += 1
    }
    if (name && !found.has(name)) found.set(name, tag.slice(i, end))
    i = end + 1
  }

  return found
}

function httpsUrl(raw: string | undefined, base: string): string | undefined {
  if (!raw) return undefined
  try {
    const url = new URL(decodeEntities(raw.trim()), base)

    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.href.length <= LIMITS.image
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}

export function parseLinkMeta(html: string, pageUrl: string): LinkMeta {
  const headEnd = html.search(/<\/head\s*>|<body[\s>]/i)
  const head = headEnd >= 0 ? html.slice(0, headEnd) : html
  const meta = new Map<string, string>()

  for (const match of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0])
    const key = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase()
    const content = attrs.get('content')

    if (key && content !== undefined && !meta.has(key)) meta.set(key, content)
  }
  const pageTitle = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1]
  const first = (...keys: string[]) =>
    keys.map((key) => meta.get(key)).find((value) => value?.trim())

  const title = clean(first('og:title', 'twitter:title') ?? pageTitle, LIMITS.title)
  const description = clean(
    first('og:description', 'twitter:description', 'description'),
    LIMITS.description,
  )
  const siteName = clean(first('og:site_name'), LIMITS.siteName)
  const image = httpsUrl(
    first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'),
    pageUrl,
  )

  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(siteName ? { siteName } : {}),
    ...(image ? { image } : {}),
  }
}
