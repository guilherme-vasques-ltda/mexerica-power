import {
  androidBrand,
  decodeEntities,
  desktopBrand,
  isPresentationField,
} from './visible-brand-policy.mjs'

const tagStart = /<(?:\/?[a-z_][\w.:-]*|!DOCTYPE)/iy
const tagEnd = /(?:[^<>"']|"[^"]*"|'[^']*')*>/y
const attributeToken = /(?<![\w.:-])([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/g
const special = new Map([
  ['<!--', '-->'],
  ['<![CDATA[', ']]>'],
  ['<?', '?>'],
])

function* markupTokens(source) {
  let index = 0

  while (index < source.length) {
    const boundary = source.indexOf('<', index)

    if (boundary < 0 || boundary > index) {
      const end = boundary < 0 ? source.length : boundary

      const token = { raw: source.slice(index, end), index }

      index = end
      yield token
      continue
    }
    const prefix = [...special.keys()].find((key) => source.startsWith(key, index))

    tagStart.lastIndex = index
    const start = tagStart.exec(source)

    tagEnd.lastIndex = tagStart.lastIndex
    const end = start && tagEnd.exec(source)
    let raw = end ? source.slice(index, tagEnd.lastIndex) : '<'

    if (prefix) {
      const suffix = special.get(prefix)
      const close = source.indexOf(suffix, index + prefix.length)

      if (close >= 0) raw = source.slice(index, close + suffix.length)
    }
    yield { raw, index }
    index += raw.length
  }
}
const visibleAttributes =
  /^(?:alt|aria-(?:label|description)|contentDescription|description|hint|label|placeholder|prompt|summary|text|title|value)$/
const links = /^(?:action|data|formaction|href|poster|src|srcset|url)$/
const metadata = /^(?:CFBundleDisplayName|CFBundleName|NS\w+UsageDescription)$/
const androidGenerated = /^apps\/android\/app\/src\/main\/res\/values[^/]*\/strings[^/]*\.xml$/
const androidElement = /^(?:string|plurals|string-array)$/
const voidTag = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i
const invisible = /^(?:head|script|style|template)$/i

function cssCandidates(source, offset, context) {
  const openings = /\/\*|["']|\burl\(/gi
  const candidates = []

  for (let match = openings.exec(source); match; match = openings.exec(source)) {
    const [opening] = match

    if (opening === '/*') {
      const end = source.indexOf('*/', openings.lastIndex)

      openings.lastIndex = end < 0 ? source.length : end + 2
    } else if (opening === '"' || opening === "'") {
      const end = source.indexOf(opening, openings.lastIndex)

      openings.lastIndex = end < 0 ? source.length : end + 1
    } else {
      const end = source.indexOf(')', openings.lastIndex)

      if (end < 0) break
      const value = source
        .slice(openings.lastIndex, end)
        .trim()
        .replace(/^["']|["']$/g, '')

      candidates.push({
        value,
        offset: offset + match.index,
        context,
        destination: true,
        asset: true,
      })
      openings.lastIndex = end + 1
    }
  }

  return candidates
}

function attributes(raw, offset, tag) {
  const output = []

  for (const match of raw.matchAll(attributeToken)) {
    const name = match[1].split(':').at(-1)
    const value = match[2] ?? match[3] ?? match[4]
    const location = offset + match.index
    const context = `${tag}.@${match[1]}`

    if (name === 'style') output.push(...cssCandidates(value, location, context))
    if (links.test(name))
      output.push({
        value,
        offset: location,
        context,
        destination: true,
        asset: tag !== 'a' && tag !== 'form',
      })
    if (visibleAttributes.test(name))
      output.push({ value, offset: location, context, copy: true, destination: true })
  }

  return output
}

function textCandidate(raw, context, offset) {
  return { value: raw, context, offset, copy: true, destination: true }
}

function collectText(raw, index, stack, xml, candidates) {
  const current = stack.at(-1)
  const value = raw.startsWith('<![CDATA[') ? raw.slice(9, -3) : raw
  const tag = current?.tag ?? 'document'

  if (tag === 'style') candidates.push(...cssCandidates(value, index, 'style.url'))
  if (!value.trim() || tag === 'style') return
  if (xml && current) {
    current.text += value
    current.offset ??= index

    return
  }
  if (tag === 'key') return
  if (
    !stack.some(({ tag }) => invisible.test(tag) && tag !== 'head') &&
    (!stack.some(({ tag }) => tag === 'head') || tag === 'title')
  ) {
    candidates.push(textCandidate(value, `${tag}.text`, index))
  }
}

function closeXml(frame, parent, candidates, path) {
  if (!frame) return
  if (frame.tag === 'key' && parent) {
    parent.key = decodeEntities(frame.text.trim())

    return
  }
  const key = frame.name ?? parent?.key ?? parent?.name
  const visible =
    androidElement.test(frame.tag) ||
    (frame.tag === 'item' && parent?.resource) ||
    /^(?:title|desc)$/i.test(frame.tag) ||
    metadata.test(key ?? '') ||
    (frame.tag === 'string' && path.endsWith('.stringsdict') && !key?.startsWith('NSString'))

  if (visible && frame.text.trim()) {
    candidates.push(textCandidate(frame.text, `${frame.tag}.${key ?? 'text'}`, frame.offset))
  } else if (parent?.resource && frame.text) {
    parent.text += frame.text
    parent.offset ??= frame.offset
  }
  if (parent && frame.tag !== 'item') parent.key = undefined
}

function tokenizeMarkup(source, path, xml) {
  const stack = []
  const candidates = []
  let offset = 0

  for (const { raw, index } of markupTokens(source)) {
    if (index !== offset) break
    offset += raw.length
    if (raw.startsWith('<!--') || /^<\?|^<!doctype/i.test(raw)) continue
    if (raw === '<' && xml) throw new Error(`Invalid XML in ${path}`)
    const name = /^<(\/?)([\w.:-]+)/.exec(raw)

    if (!name) {
      collectText(raw, index, stack, xml, candidates)
      continue
    }
    const [, closing, rawTag] = name
    const tag = xml ? rawTag : rawTag.toLowerCase()

    if (closing) {
      if (xml && stack.at(-1)?.tag !== tag) throw new Error(`Unbalanced XML in ${path}`)
      const frame = stack.pop()

      if (xml) closeXml(frame, stack.at(-1), candidates, path)
    } else {
      candidates.push(...attributes(raw, index, tag))
      if (!raw.endsWith('/>') && (xml || !voidTag.test(tag))) {
        stack.push({
          tag,
          name: /\bname\s*=\s*["']([^"']*)/.exec(raw)?.[1],
          text: '',
          resource: androidElement.test(tag) || stack.at(-1)?.resource,
        })
      }
    }
  }
  if (xml && (stack.length || offset !== source.length))
    throw new Error(`Unbalanced XML in ${path}`)

  return candidates
}

export function extractMarkup(source, path, { xml = false, android = false } = {}) {
  if (/\.s?css$/.test(path)) return cssCandidates(source, 0, 'css.url')
  const candidates = tokenizeMarkup(source, path, xml)

  if (!android || !androidGenerated.test(path)) return candidates

  // Gradle rewrites the raw selected element bodies, before XML entity decoding.
  return candidates.map((candidate) =>
    /^(?:string|item|plurals|string-array)\.[^@]/.test(candidate.context)
      ? { ...candidate, value: androidBrand(candidate.value) }
      : candidate,
  )
}

export function extractJson(source, path, options = {}) {
  const entries = JSON.parse(source)
  const candidates = []
  let offset = 0

  function visit(value, names) {
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) visit(child, [...names, key])
    } else if (
      typeof value === 'string' &&
      (options.locale ||
        /^(?:value|productName|short_name)$/.test(names.at(-1)) ||
        isPresentationField(names.at(-1)))
    ) {
      const match = source.indexOf(JSON.stringify(value), offset)

      if (match >= 0) offset = match + JSON.stringify(value).length
      const key = names.at(-1)
      const shown =
        options.locale && options.signIn && key === 'Web sign-in (nuphos.ai)'
          ? value.replace('nuphos.ai', 'mexerica.app')
          : value

      candidates.push({
        ...textCandidate(
          shown,
          options.locale ? `locale.${key}` : `json.${names.join('.')}`,
          Math.max(0, match),
        ),
        asset: key === 'icon' || key === 'src',
        transform: options.locale && options.translation ? desktopBrand : undefined,
      })
    }
  }

  visit(path === 'apps/desktop/package.json' ? entries.build : entries, [])

  return candidates
}
