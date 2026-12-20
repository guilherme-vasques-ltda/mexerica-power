// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Spec-compliant GraphQL lexer (Sept 2025 escapes & source chars) for Linear provenance (MEP-900).
import { AppError } from '@/lib/errors'

export type GraphqlTokenKind = 'name' | 'string' | 'number' | 'punct'
export type GraphqlToken = { kind: GraphqlTokenKind; value: string }
export type LinearTextField = 'body' | 'description' | 'content'
export type ValueNode =
  | { kind: 'variable'; name: string }
  | { kind: 'string' }
  | { kind: 'object'; fields: Map<string, ValueNode> }
  | { kind: 'other' }
export type StampBinding =
  { kind: 'object'; varName: string; field: LinearTextField } | { kind: 'string'; varName: string }

export type SelectionNode =
  | { kind: 'field'; name: string; args: Map<string, ValueNode>; selectionSet?: SelectionNode[] }
  | { kind: 'fragment_spread'; name: string }
  | { kind: 'inline_fragment'; selectionSet: SelectionNode[] }

export type OperationNode = {
  kind: 'query' | 'mutation' | 'subscription'
  name: string | null
  variables: Set<string>
  usedVars: Set<string>
  hasVarDefaults: boolean
  selectionSet: SelectionNode[]
}

export type FragmentNode = { selectionSet: SelectionNode[]; usedVars: Set<string> }

export type ParsedGraphqlDocument = {
  operations: OperationNode[]
  fragments: Map<string, FragmentNode>
}

export const LINEAR_MUTATION_TEXT_FIELD: Readonly<Record<string, LinearTextField>> = {
  commentCreate: 'body',
  commentUpdate: 'body',
  issueCreate: 'description',
  issueUpdate: 'description',
  documentCreate: 'content',
  documentUpdate: 'content',
}

const TEXT_FIELDS = new Set<string>(['body', 'description', 'content'])
const SIMPLE_ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't'])
const HEX_4 = /^[0-9A-Fa-f]{4}$/u
const HEX_PLUS = /^[0-9A-Fa-f]+$/u
const PUNCT = new Set(['{', '}', '(', ')', '[', ']', ':', '$', '!', '=', '@', '|', '&'])

export const graphqlBlocked = (msg: string) => new AppError(403, 'provenance_stamp_required', msg)
const blocked = graphqlBlocked

function isDisallowedControl(code: number): boolean {
  return (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f
}

function isNameStart(ch: string): boolean {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_'
}

function isNameChar(ch: string): boolean {
  return isNameStart(ch) || (ch >= '0' && ch <= '9')
}

function rejectInlineText(entries: Iterable<[string, ValueNode]>, label: string): void {
  for (const [k, v] of entries) {
    if (TEXT_FIELDS.has(k) && v.kind === 'string') throw blocked(`Inline ${k} literal in ${label}`)
  }
}

export function extractMutationBinding(
  fieldName: string,
  requiredField: LinearTextField,
  args: Map<string, ValueNode>,
): StampBinding {
  rejectInlineText(args, fieldName)
  const inputArg = args.get('input')

  if (inputArg?.kind === 'variable')
    return { kind: 'object', varName: inputArg.name, field: requiredField }
  if (inputArg?.kind === 'object') {
    rejectInlineText(inputArg.fields, fieldName)
    const target = inputArg.fields.get(requiredField)

    if (target?.kind === 'variable') return { kind: 'string', varName: target.name }
    throw blocked(`${fieldName} must bind input.${requiredField} to a GraphQL variable`)
  }
  const directArg = args.get(requiredField)

  if (directArg?.kind === 'variable') return { kind: 'string', varName: directArg.name }
  throw blocked(`${fieldName} must bind ${requiredField} via a GraphQL variable`)
}

function readBlockString(src: string, start: number): number {
  let i = start + 3

  while (i < src.length) {
    const code = src.charCodeAt(i)

    if (isDisallowedControl(code))
      throw blocked('Invalid control character in GraphQL block string')
    if (src[i] === '\\' && src.startsWith('"""', i + 1)) {
      i += 4
      continue
    }
    if (src.startsWith('"""', i)) return i + 3
    i += 1
  }
  throw blocked('Unterminated GraphQL block string')
}

function readBracedUnicodeEscape(src: string, uIndex: number): number {
  const close = src.indexOf('}', uIndex + 2)

  if (close < 0) throw blocked('Unterminated braced Unicode escape in GraphQL string')
  const hex = src.slice(uIndex + 2, close)

  if (!HEX_PLUS.test(hex)) throw blocked('Invalid braced Unicode escape in GraphQL string')
  const cp = Number.parseInt(hex, 16)

  if (cp > 0x10_ff_ff || (cp >= 0xd8_00 && cp <= 0xdf_ff)) {
    throw blocked('Invalid Unicode scalar value in GraphQL string escape')
  }

  return close + 1
}

function readUnicodeEscape(src: string, uIndex: number): number {
  if (src[uIndex + 1] === '{') return readBracedUnicodeEscape(src, uIndex)
  const hex = src.slice(uIndex + 1, uIndex + 5)

  if (!HEX_4.test(hex)) throw blocked('Invalid 4-digit Unicode escape in GraphQL string')
  const unit = Number.parseInt(hex, 16)

  if (unit >= 0xdc_00 && unit <= 0xdf_ff) {
    throw blocked('Unpaired low surrogate in GraphQL string escape')
  }
  if (unit < 0xd8_00 || unit > 0xdb_ff) return uIndex + 5
  if (!src.startsWith('\\u', uIndex + 5)) {
    throw blocked('Unpaired high surrogate in GraphQL string escape')
  }
  const lowHex = src.slice(uIndex + 7, uIndex + 11)

  if (!HEX_4.test(lowHex)) throw blocked('Invalid surrogate pair in GraphQL string escape')
  const low = Number.parseInt(lowHex, 16)

  if (low < 0xdc_00 || low > 0xdf_ff) {
    throw blocked('Invalid low surrogate in GraphQL string escape')
  }

  return uIndex + 11
}

function readQuotedString(src: string, start: number): number {
  let i = start + 1

  while (i < src.length) {
    const ch = src[i] ?? ''
    const code = src.charCodeAt(i)

    if (ch === '"') return i + 1
    if (ch === '\n' || ch === '\r' || isDisallowedControl(code)) {
      throw blocked('Invalid character in GraphQL string literal')
    }
    if (ch === '\\') {
      const esc = src[i + 1] ?? ''

      if (SIMPLE_ESCAPES.has(esc)) {
        i += 2
        continue
      }
      if (esc === 'u') {
        i = readUnicodeEscape(src, i + 1)
        continue
      }
      throw blocked(`Invalid escape sequence \\${esc} in GraphQL string`)
    }
    i += 1
  }
  throw blocked('Unterminated GraphQL string')
}

function readWord(src: string, start: number, pred: (ch: string) => boolean): number {
  let end = start + 1

  while (end < src.length) {
    const ch = src[end]

    if (ch === undefined || !pred(ch)) break
    end += 1
  }

  return end
}

function nextToken(src: string, i: number): { token: GraphqlToken; next: number } {
  const ch = src[i] ?? ''

  if (src.startsWith('...', i)) return { token: { kind: 'punct', value: '...' }, next: i + 3 }
  if (src.startsWith('"""', i)) {
    return { token: { kind: 'string', value: '"""' }, next: readBlockString(src, i) }
  }
  if (ch === '"') return { token: { kind: 'string', value: '"' }, next: readQuotedString(src, i) }
  if (PUNCT.has(ch)) return { token: { kind: 'punct', value: ch }, next: i + 1 }
  if (isNameStart(ch)) {
    const end = readWord(src, i, isNameChar)

    return { token: { kind: 'name', value: src.slice(i, end) }, next: end }
  }
  if ((ch >= '0' && ch <= '9') || ch === '-') {
    const end = readWord(src, i, (c) => /[\d.eE+-]/u.test(c))
    const after = src[end] ?? ''

    if (after && (isNameStart(after) || after === '.')) {
      throw blocked('Invalid character immediately following GraphQL number token')
    }

    return { token: { kind: 'number', value: src.slice(i, end) }, next: end }
  }
  throw blocked(`Unsupported token in GraphQL document: ${ch}`)
}

export function tokenizeGraphql(src: string): GraphqlToken[] {
  const tokens: GraphqlToken[] = []
  let i = 0

  while (i < src.length) {
    const ch = src[i] ?? ''
    const code = src.charCodeAt(i)

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ',' || ch === '\uFEFF') {
      i += 1
      continue
    }
    if (isDisallowedControl(code)) {
      throw blocked('Invalid control character in GraphQL document')
    }
    if (ch === '#') {
      while (i < src.length && src[i] !== '\n' && src[i] !== '\r') {
        if (isDisallowedControl(src.charCodeAt(i))) {
          throw blocked('Invalid control character in GraphQL comment')
        }
        i += 1
      }
      continue
    }
    const { token, next } = nextToken(src, i)

    tokens.push(token)
    i = next
  }

  return tokens
}
