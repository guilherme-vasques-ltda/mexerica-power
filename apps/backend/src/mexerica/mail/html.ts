// Message HTML as the app may show it: no scripts, forms, frames, outside styles or silent requests.
import sanitizeHtml from 'sanitize-html'

/** Lets through colors, sizes and keywords; never `url(`, `expression(` or an escape. */
const PLAIN = [/^[\w\s#%.,()'"-]*$/u]
const hidden = /url|expression|image|attr|var/iu
const STYLES = [
  ['color', 'background-color', 'font', 'font-family', 'font-size', 'font-style', 'font-weight'],
  ['line-height', 'letter-spacing', 'text-align', 'text-decoration', 'text-transform'],
  ['vertical-align', 'white-space', 'width', 'max-width', 'height', 'border', 'border-top'],
  ['border-right', 'border-bottom', 'border-left', 'border-collapse', 'border-color'],
  ['border-radius', 'border-style', 'border-width', 'border-spacing', 'padding', 'padding-top'],
  ['padding-right', 'padding-bottom', 'padding-left', 'margin', 'margin-top', 'margin-right'],
  ['margin-bottom', 'margin-left', 'list-style-type'],
].flat()
const SIZED = ['align', 'valign', 'width', 'height', 'bgcolor']

/** Cleaning runs in one go and costs more with every tag, so the rest of a longer message is left out. */
const TAGS = 30_000
/** A longer style is dropped whole. */
const STYLE_CHARS = 4000
/** A longer address of a link or an image is dropped whole. */
const ADDRESS_CHARS = 8000
/** The same image can be shown many times, and each time it is written out again. */
const INLINE_CHARS = 32 * 1024 * 1024

/** `truncated`: the end of the message was left out. */
export type CleanHtml = { html: string; blockedImages: number; truncated?: true }

function firstTags(html: string) {
  let end = -1

  for (let count = 0; count <= TAGS; count++) {
    end = html.indexOf('<', end + 1)
    if (end < 0) return html
  }

  return html.slice(0, end)
}

const ENDS_LINE = /^(?:br\b|\/(?:blockquote|caption|center|d[dlt]|div|h[1-6]|li|p|pre|tr)$)/u
const ENDS_CELL = /^\/t[dh]$/u

/** The words of HTML that `cleanHtml` already cleaned, one line for each block. */
export function textOfHtml(clean: string): string {
  // Clean HTML writes `<` only where a tag starts.
  const [first = '', ...rest] = clean.replace(/\s+/gu, ' ').split('<')
  const words = rest.map((piece) => {
    const end = piece.indexOf('>')

    if (end < 0) return ''
    const tag = piece.slice(0, end)

    return `${ENDS_LINE.test(tag) ? '\n' : ENDS_CELL.test(tag) ? ' ' : ''}${piece.slice(end + 1)}`
  })
  const lines = [first, ...words]
    .join('')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .split('\n')
    .map((line) => line.replace(/\s+/gu, ' ').trim())

  return lines
    .filter((line, index) => line || lines[index - 1])
    .join('\n')
    .trim()
}

/** The `cid:` names an HTML body shows, so only those parts are read. */
export const inlineImageIds = (html: string): string[] => [
  ...new Set(
    [...html.matchAll(/\bcid:([^\s"'<>)]{1,200})/giu)].map((match) => decodeId(match[1]!)),
  ),
]

function decodeId(raw: string) {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** `inline` holds the images that came inside the message, already as `data:` addresses. */
export function cleanHtml(
  html: string,
  { inline, images }: { inline: ReadonlyMap<string, string>; images: boolean },
): CleanHtml {
  let blockedImages = 0
  let inlineChars = 0
  const kept = firstTags(html)
  const source = (src: string): string | undefined => {
    if (/^cid:/iu.test(src)) {
      const image = inline.get(decodeId(src.slice(4)))

      inlineChars += image?.length ?? 0

      return inlineChars > INLINE_CHARS ? undefined : image
    }
    if (src.length > ADDRESS_CHARS || !/^(https?:)?\/\//iu.test(src)) return undefined
    if (!images) {
      blockedImages++

      return undefined
    }

    return src.replace(/^(http:)?\/\//iu, 'https://')
  }
  const cleaned = sanitizeHtml(kept, {
    allowedTags: [
      ...['a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'col', 'colgroup'],
      ...['dd', 'del', 'div', 'dl', 'dt', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr'],
      ...['i', 'img', 'ins', 'li', 'ol', 'p', 'pre', 's', 'small', 'span', 'strike', 'strong'],
      ...['sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'],
    ],
    allowedAttributes: {
      '*': ['style', 'dir', 'lang', 'title'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      font: ['color', 'face', 'size'],
      table: [...SIZED, 'border', 'cellpadding', 'cellspacing'],
      tr: SIZED,
      td: [...SIZED, 'colspan', 'rowspan'],
      th: [...SIZED, 'colspan', 'rowspan'],
      col: ['span', 'width'],
      colgroup: ['span', 'width'],
      div: ['align'],
      p: ['align'],
      ol: ['start', 'type'],
    },
    allowedStyles: { '*': Object.fromEntries(STYLES.map((name) => [name, PLAIN])) },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowedSchemesByTag: { img: ['https', 'data'] },
    allowProtocolRelative: false,
    nestingLimit: 200,
    transformTags: {
      '*': (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          ...(attribs.style
            ? {
                style: (attribs.style.length > STYLE_CHARS ? '' : attribs.style)
                  .split(';')
                  .filter((rule) => !hidden.test(rule) && !rule.includes('\\'))
                  .join(';'),
              }
            : {}),
        },
      }),
      a: (tagName, { href = '', ...attribs }) => ({
        tagName,
        attribs: {
          ...(href && href.length <= ADDRESS_CHARS ? { href } : {}),
          ...attribs,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
      img: (tagName, { src = '', ...attribs }) => {
        const shown = source(src.trim())

        return { tagName, attribs: { ...attribs, ...(shown ? { src: shown } : {}) } }
      },
    },
    exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src,
  })

  return {
    html: cleaned,
    blockedImages,
    ...(kept.length < html.length ? { truncated: true as const } : {}),
  }
}
