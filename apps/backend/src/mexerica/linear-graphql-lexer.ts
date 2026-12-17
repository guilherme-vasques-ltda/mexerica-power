// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Minimal GraphQL lexer for fail-closed Linear mutation provenance validation (MEP-900).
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

export const LINEAR_MUTATION_TEXT_FIELD: Readonly<Record<string, LinearTextField>> = {
  commentCreate: 'body',
  commentUpdate: 'body',
  issueCreate: 'description',
  issueUpdate: 'description',
  documentCreate: 'content',
  documentUpdate: 'content',
}

const TEXT_FIELDS = new Set<string>(['body', 'description', 'content'])

export const graphqlBlocked = (msg: string) => new AppError(403, 'provenance_stamp_required', msg)
const blocked = graphqlBlocked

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
const isNameStart = (ch: string) => /[A-Za-z_]/u.test(ch)
const isNameChar = (ch: string) => /\w/u.test(ch)
const PUNCT = new Set(['{', '}', '(', ')', '[', ']', ':', '$', '!', '=', '@', '|', '&'])

function readBlockString(src: string, start: number): number {
  let i = start + 3

  while (i < src.length) {
    if (src[i] === '\\' && src.startsWith('"""', i + 1)) {
      i += 4
      continue
    }
    if (src.startsWith('"""', i)) return i + 3
    i += 1
  }
  throw blocked('Unterminated GraphQL block string in mutation')
}

function readQuotedString(src: string, start: number): number {
  let i = start + 1

  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2
      continue
    }
    if (src[i] === '\n' || src[i] === '\r') throw blocked('Invalid GraphQL string literal')
    if (src[i] === '"') return i + 1
    i += 1
  }
  throw blocked('Unterminated GraphQL string in mutation')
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
  if (/[0-9-]/u.test(ch)) {
    const end = readWord(src, i, (c) => /[0-9.eE+-]/u.test(c))

    return { token: { kind: 'number', value: src.slice(i, end) }, next: end }
  }
  throw blocked(`Unsupported token in GraphQL document: ${ch}`)
}

export function tokenizeGraphql(src: string): GraphqlToken[] {
  const tokens: GraphqlToken[] = []
  let i = 0

  while (i < src.length) {
    const ch = src[i] ?? ''

    if (/[\s,\uFEFF]/u.test(ch)) {
      i += 1
      continue
    }
    if (ch === '#') {
      // GraphQL spec §2.1.3: LineTerminator is LF (\n), CR (\r), or CRLF (\r\n).
      while (i < src.length && src[i] !== '\n' && src[i] !== '\r') i += 1
      continue
    }
    const { token, next } = nextToken(src, i)

    tokens.push(token)
    i = next
  }

  return tokens
}
