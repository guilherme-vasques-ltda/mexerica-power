import { ErrorCodes, html as specification, parse } from 'parse5'

import {
  EXPORT_POLICY,
  RESPONSIVE_DEFAULTS_CSS,
} from '../../../../../packages/page-export/src/assemble.ts'

import type { DefaultTreeAdapterMap } from 'parse5'

const elements = new Set(
  'html head body title meta style main header footer section article aside nav div span h1 h2 h3 h4 h5 h6 p pre code blockquote ul ol li dl dt dd table caption thead tbody tfoot tr th td em strong small b i s u mark sub sup br hr figure figcaption img'.split(
    ' ',
  ),
)
const imgSource = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/u
const maxPixels = 2048 * 2048
const shortNumber = /^[1-9]\d{0,3}$/u
const exportedHead = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${EXPORT_POLICY}">`
const exportRecovery = new Set([
  ErrorCodes.misplacedDoctype,
  ErrorCodes.misplacedStartTagForHeadElement,
  ErrorCodes.abandonedHeadElementChild,
  ErrorCodes.endTagWithoutMatchingOpenElement,
])

async function staticImage(source: string) {
  const match = source.match(imgSource)

  if (!match?.[2]) return false
  const data = Buffer.from(match[2], 'base64')

  if (match[1] === 'png' && data.includes('acTL')) return false
  try {
    const image = () => new Bun.Image(data, { maxPixels })
    const { format, width, height } = await image().metadata()

    if (format !== match[1] || width * height > maxPixels) return false
    await image().resize(2, 2).png().bytes()

    return true
  } catch {
    return false
  }
}

function attributeAllowed(tag: string, name: string, value: string): boolean {
  if (name === 'lang') return /^[a-z\d-]{1,35}$/iu.test(value)
  if (name === 'dir') return ['rtl', 'ltr', 'auto'].includes(value)
  if (tag === 'img') return name === 'alt' || name === 'src'
  if (['td', 'th'].includes(tag))
    return ['colspan', 'rowspan'].includes(name) && shortNumber.test(value)

  return false
}

function safeMetadata(attrs: DefaultTreeAdapterMap['element']['attrs']) {
  if (attrs.some(({ namespace }) => namespace)) return false
  const byName = new Map(attrs.map(({ name, value }) => [name, value]))

  if (attrs.length === 1) return byName.get('charset')?.toLowerCase() === 'utf-8'
  if (attrs.length !== 2) return false
  const content = byName.get('content')

  if (byName.get('http-equiv')?.toLowerCase() === 'content-security-policy')
    return content === EXPORT_POLICY

  return (
    byName.get('name')?.toLowerCase() === 'viewport' &&
    /^width=device-width(?:,\s*initial-scale=1(?:\.0)?)?(?:,\s*viewport-fit=cover)?$/u.test(
      content ?? '',
    )
  )
}

export async function reviewablePage(html: string): Promise<boolean> {
  if (!html.trim() || Buffer.byteLength(html) > 2_000_000) return false
  const fromExporter = html.startsWith(exportedHead)
  let invalid = false
  const document = parse(html, {
    onParseError: ({ code }) => {
      if (code !== ErrorCodes.missingDoctype && !(fromExporter && exportRecovery.has(code)))
        invalid = true
    },
  })
  const pending: DefaultTreeAdapterMap['node'][] = [document]
  const images: string[] = []

  if (invalid) return false
  while (pending.length) {
    const node = pending.pop()!

    if (node.nodeName === '#comment') return false
    if ('tagName' in node) {
      const { tagName, namespaceURI, attrs } = node

      if (namespaceURI !== specification.NS.HTML || !elements.has(tagName)) return false
      if (tagName === 'meta') {
        if (!safeMetadata(attrs)) return false
      } else if (tagName === 'style') {
        const child = node.childNodes[0]

        if (
          attrs.length ||
          node.childNodes.length !== 1 ||
          !child ||
          !('value' in child) ||
          child.value !== RESPONSIVE_DEFAULTS_CSS
        )
          return false
      } else if (
        attrs.some(
          ({ name, value, namespace }) => namespace || !attributeAllowed(tagName, name, value),
        )
      ) {
        return false
      }
      if (tagName === 'img') {
        const src = attrs.find(({ name }) => name === 'src')?.value

        if (!src || images.length >= 8) return false
        images.push(src)
      }
    }
    if ('childNodes' in node) for (const child of node.childNodes) pending.push(child)
  }

  for (const source of images) if (!(await staticImage(source))) return false

  return true
}
