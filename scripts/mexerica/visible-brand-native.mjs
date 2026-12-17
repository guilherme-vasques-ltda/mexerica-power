import { isVerifiedImage, isPresentationField } from './visible-brand-policy.mjs'

const iosSinks =
  /^(?:Text|Label|Button|Link|Alert|TextField|SecureField|Menu|Toggle|Picker|Section|LabeledContent|NSLocalizedString|navigationTitle|navigationBarTitle|accessibilityLabel|accessibilityHint|alert|confirmationDialog|setTitle|setMessage)$/
const androidSinks =
  /^(?:Text|BasicText|AnnotatedString|stringResource|makeText|setTitle|setMessage|setContentTitle|setContentText|setSubText|setContentDescription|setTicker|setPositiveButton|setNegativeButton)$/
const destinationSinks =
  /^(?:URL|NSURL|Uri|parse|openURL|openUrl|openExternal|loadUrl|navigate|redirect|Intent|setData)$/
const assetSinks = /^(?:Image|UIImage|NSImage|painterResource|setImage)$/
const plistSetting =
  /^(?:INFOPLIST_KEY_)?(?:CFBundleDisplayName|CFBundleName|NS\w+UsageDescription)$/

function commentEnd(source, offset) {
  let depth = 1
  const pair = /\/\*|\*\//g

  pair.lastIndex = offset + 2
  for (const match of source.matchAll(pair)) {
    depth += match[0] === '/*' ? 1 : -1
    if (depth === 0) return match.index + 2
  }

  return source.length
}

function interpolationEnd(source, offset, ios) {
  let depth = 1

  for (const token of nativeTokens(source, ios, offset)) {
    if (token.kind !== 'symbol') continue
    if (token.value === (ios ? '(' : '{')) depth++
    if (token.value === (ios ? ')' : '}')) depth--
    if (depth === 0) return token.end
  }

  return source.length
}

function readString(source, start, opening, ios) {
  const [, hashes = '', quotes] = opening
  const close = quotes + hashes
  const interpolator = ios ? `\\${hashes}(` : '${'
  const escape = `\\${hashes}`
  const escaped = { n: '\n', r: '\r', t: '\t' }
  let end = start + opening[0].length
  let value = ''

  while (end < source.length && !source.startsWith(close, end)) {
    if (source.startsWith(interpolator, end)) {
      end = interpolationEnd(source, end + interpolator.length, ios)
      value += '{}'
    } else if (source.startsWith(escape, end) && (ios || quotes.length === 1)) {
      const cursor = end + escape.length
      const unicode = /^(?:u\{([a-f\d]{1,6})\}|u([a-f\d]{4}))/i.exec(source.slice(cursor))

      if (unicode && Number.parseInt(unicode[1] ?? unicode[2], 16) <= 0x10ffff) {
        value += String.fromCodePoint(Number.parseInt(unicode[1] ?? unicode[2], 16))
        end = cursor + unicode[0].length
      } else {
        value += escaped[source[cursor]] ?? source[cursor] ?? ''
        end = cursor + 1
      }
    } else {
      value += source[end++]
    }
  }

  return { kind: 'string', value, start, end: end + close.length }
}

export function* nativeTokens(source, ios, offset = 0) {
  // eslint-disable-next-line sonarjs/regex-complexity -- These alternatives tokenize strings, symbols and comments.
  const next = /\s+|\/\/[^\n]*|\/\*|(#*)("""|")|'(?:\\.|[^'\\\n])*'|[\w$]+|==|!=|\?\.|./y

  next.lastIndex = offset

  while (next.lastIndex < source.length) {
    const match = next.exec(source)

    if (!match) break
    const [value] = match
    const start = match.index
    const end = next.lastIndex

    if (/^\s|^\/\//.test(value)) continue
    if (value === '/*') {
      next.lastIndex = commentEnd(source, start)
      continue
    }
    if (match[2]) {
      const token = readString(source, start, match, ios)

      next.lastIndex = token.end
      yield token
    } else if (!value.startsWith("'")) {
      yield { kind: /^\w/.test(value) ? 'word' : 'symbol', value, start, end }
    }
  }
}

function updateStack(stack, tokens, index) {
  const { value, kind } = tokens[index]

  if (kind !== 'symbol') return
  const previous = tokens[index - 1]

  if (value === '(' || value === '[' || value === '{') {
    stack.push({
      delimiter: value,
      name: value === '(' && previous?.kind === 'word' ? previous.value : '',
      argument: 0,
    })
  } else if (value === ')' || value === ']' || value === '}') {
    stack.pop()
  } else if (value === ',' && stack.length) {
    stack.at(-1).argument++
  }
}

const sourceFixture = (value) =>
  /^nuphos\/nuphos#631 check_suite\.completed\n\nAll checks passed\.$/.test(value)

function nativeContext(tokens, index, frame, ios, path) {
  const previous = tokens[index - 1]?.value
  const field = /^[:=]$/.test(previous ?? '') ? tokens[index - 2]?.value : ''
  const call = frame?.name ?? ''
  const argument = frame?.argument ?? 0

  if (path.endsWith('.strings'))
    return previous === '=' ? { context: `strings.${tokens[index - 2]?.value}`, copy: true } : null
  if (path.endsWith('.pbxproj'))
    return plistSetting.test(field) ? { context: field, copy: true } : null
  if (/^(?:==|!=)$/.test(previous ?? '') || /^(?:==|!=)$/.test(tokens[index + 1]?.value ?? ''))
    return null
  if (assetSinks.test(call))
    return {
      context: `${call}.asset`,
      asset: !isVerifiedImage(path, tokens[index].value),
      destination: true,
    }
  if (destinationSinks.test(call)) return { context: `${call}.destination`, destination: true }
  if (
    ios &&
    call === 'init' &&
    field === 'text' &&
    path.endsWith('/TranscriptList.swift') &&
    sourceFixture(tokens[index].value)
  )
    return null
  if (call === 'contains' || call === 'hasSuffix' || call === 'hasPrefix') return null

  const copy =
    (ios ? iosSinks : androidSinks).test(call) || (field !== 'name' && isPresentationField(field))

  if (!copy || (call === 'makeText' && argument === 0)) return null

  return {
    context: isPresentationField(field)
      ? `${call || 'property'}.${field}`
      : `${call}.argument[${argument}]`,
    copy: true,
    destination: true,
    directIdentifier: /^(?:Text|BasicText|navigationTitle|setContentTitle)$/.test(call),
  }
}

export function extractNative(source, path, ios) {
  const tokens = [...nativeTokens(source, ios)]
  const stack = []
  const candidates = []

  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'string' || (token.kind === 'word' && path.endsWith('.pbxproj'))) {
      const frame = stack.at(-1)
      const context = nativeContext(tokens, index, frame, ios, path)

      if (context) {
        let value = token.value

        for (
          let next = index + 1;
          tokens[next]?.value === '+' && tokens[next + 1]?.kind === 'string';
          next += 2
        ) {
          value += tokens[next + 1].value
        }
        candidates.push({ ...context, value, offset: token.start })
      }
    } else {
      updateStack(stack, tokens, index)
    }
  }

  return candidates
}
