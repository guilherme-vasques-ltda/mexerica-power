// An SVG in a skill may only draw. It is read as XML, as a browser reads it, and it must be made
// of known shapes: what runs, opens an address or brings in another file is not a drawing.
import { SaxesParser } from 'saxes'

import { isMedia } from './media'
import { matcher } from './patterns'

import type { SaxesAttributeNS, SaxesTagNS } from 'saxes'

const SVG = 'http://www.w3.org/2000/svg'
const XLINK = 'http://www.w3.org/1999/xlink'
const XML = 'http://www.w3.org/XML/1998/namespace'
const XMLNS = 'http://www.w3.org/2000/xmlns/'
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
/** The W3C's own namespaces are the ones a browser acts on; the notes of a drawing program are not. */
const ACTED_ON = /^https?:\/\/www\.w3\.org\//iu

const DRAWS = new Set(
  (
    'svg g defs symbol use title desc metadata switch a view style image path rect circle ellipse ' +
    'line polyline polygon text tspan textpath tref lineargradient radialgradient stop pattern ' +
    'clippath mask marker filter animate animatemotion animatetransform animatecolor set mpath ' +
    'feblend fecolormatrix fecomponenttransfer fecomposite feconvolvematrix fediffuselighting ' +
    'fedisplacementmap fedistantlight fedropshadow feflood fefunca fefuncb fefuncg fefuncr ' +
    'fegaussianblur feimage femerge femergenode femorphology feoffset fepointlight ' +
    'fespecularlighting fespotlight fetile feturbulence'
  ).split(' '),
)

const PICTURE = /^data:image\/(png|jpe?g|webp);base64,([a-z\d+/=]+)$/iu
const CSS_ESCAPE = /\\(?:([\da-f]{1,6})\s?|([^\n]))/giu
const CSS_URL = /url\(([^)]*)\)/giu
const reaches = matcher(
  /@import|(?:url|src|image|image-set|cross-fade|expression)\(|-moz-binding|behavior\s*:/iu,
  /(?:java|vb)script:|\/\//iu,
)
const ADDRESS = /^(?:[a-z][a-z\d+.-]*:)?\/\/|^(?:javascript|vbscript|data|file|blob|https?|ftp):/iu

/** A browser drops these inside an address, so `java&#10;script:` is one. */
const packed = (value: string) => value.replace(/[\p{Cc}\s]/gu, '')

/** A place in the same drawing, or a picture that really is one. */
function staysInside(address: string): boolean {
  const value = packed(address)

  if (!value || value.startsWith('#')) return true
  const [, type = '', data = ''] = PICTURE.exec(value) ?? []

  return !!type && isMedia(`picture.${type}`, Buffer.from(data, 'base64'))
}

function styleReaches(css: string): boolean {
  const plain = css
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(CSS_ESCAPE, (_, code: string | undefined, char: string | undefined) => {
      const point = code ? Number.parseInt(code, 16) : 0

      return char ?? (point <= 0x10_ff_ff ? String.fromCodePoint(point) : '')
    })

  return reaches(
    plain.replace(CSS_URL, (whole: string, address: string) =>
      staysInside(packed(address).replace(/^["']|["']$/gu, '')) ? '' : whole,
    ),
  )
}

/** Words for a person, which a browser never follows. */
const LABEL = /^(?:data-|aria-|id$|class$)/u

function attributeActs({ uri, local, value }: SaxesAttributeNS): boolean {
  const name = local.toLowerCase()

  if (uri === XMLNS) return false
  if (name.startsWith('on')) return true
  if (uri === XML) return name === 'base'
  if (uri && uri !== XLINK && uri !== SVG) return ACTED_ON.test(uri) && uri !== RDF
  if (name === 'href' || name === 'src') return !staysInside(value)
  if (name === 'attributename') return /^(?:.*:)?(?:href|src|on.*)$/iu.test(packed(value))
  if (LABEL.test(name)) return false

  return ADDRESS.test(packed(value)) ? !staysInside(value) : styleReaches(value)
}

function elementActs({ uri, local, attributes }: SaxesTagNS): boolean {
  const known = uri === SVG || uri === ''

  if (known ? !DRAWS.has(local.toLowerCase()) : ACTED_ON.test(uri) && uri !== RDF) return true

  return Object.values(attributes).some(attributeActs)
}

export type SvgReading = {
  /** Nothing in it runs, opens an address or brings in another file, and it is whole XML. */
  drawing: boolean
  /** Everything written in it, decoded: a person sees the picture and an agent reads this. */
  words: string
}

export function readSvg(text: string, checkTime: () => void): SvgReading {
  const parser = new SaxesParser({ xmlns: true })
  const words: string[] = []
  let drawing = true
  let root = false
  let inStyle = false
  let style = ''
  const refuse = () => {
    drawing = false
  }
  const write = (part: string) => {
    if (inStyle) style += part
    words.push(part)
  }

  parser.on('error', refuse)
  parser.on('doctype', refuse)
  parser.on('processinginstruction', refuse)
  // Under another encoding a browser would read other characters than the ones checked here.
  parser.on('xmldecl', ({ encoding }) => {
    if (encoding && !/^(?:utf-8|us-ascii)$/iu.test(encoding)) refuse()
  })
  parser.on('opentag', (tag) => {
    checkTime()
    if (!root && tag.local !== 'svg') refuse()
    root = true
    if (elementActs(tag)) refuse()
    if (tag.local.toLowerCase() === 'style') inStyle = true
    for (const { value } of Object.values(tag.attributes))
      if (/\p{L}{2}\s+\p{L}{2}/u.test(value)) words.push(value)
  })
  parser.on('closetag', (tag) => {
    if (tag.local.toLowerCase() !== 'style') return
    if (styleReaches(style)) refuse()
    inStyle = false
    style = ''
  })
  parser.on('text', write)
  parser.on('cdata', write)
  parser.on('comment', (comment) => words.push(comment))
  parser.write(text).close()

  return { drawing: drawing && root, words: words.join(' ').replace(/\s+/gu, ' ') }
}
