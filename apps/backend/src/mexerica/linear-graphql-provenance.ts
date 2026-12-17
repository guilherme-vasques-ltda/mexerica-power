// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Strict GraphQL mutation-argument validator for Linear provenance stamping (MEP-900).
import { appendProvenanceStamp } from './connector-provenance-format'
import {
  LINEAR_MUTATION_TEXT_FIELD,
  extractMutationBinding,
  graphqlBlocked as blocked,
  tokenizeGraphql,
} from './linear-graphql-lexer'

import type { ResolvedProvenance } from './connector-provenance-format'
import type { GraphqlToken, StampBinding, ValueNode } from './linear-graphql-lexer'

const isPunct = (tok: GraphqlToken | undefined, val: string) =>
  tok?.kind === 'punct' && tok.value === val

class GraphqlMutationParser {
  private pos = 0
  constructor(private readonly tokens: readonly GraphqlToken[]) {}

  private peek(): GraphqlToken | undefined {
    return this.tokens[this.pos]
  }

  private next(): GraphqlToken {
    const tok = this.tokens[this.pos]

    if (!tok) throw blocked('Unexpected end of GraphQL document')
    this.pos += 1

    return tok
  }

  private expectPunct(p: string): void {
    const tok = this.next()

    if (!isPunct(tok, p)) throw blocked(`Expected '${p}' in GraphQL`)
  }

  private skipBalanced(open: string, close: string): void {
    this.expectPunct(open)
    let depth = 1

    while (depth > 0) {
      const tok = this.next()

      if (isPunct(tok, open)) depth += 1
      else if (isPunct(tok, close)) depth -= 1
    }
  }

  private skipDirectives(): void {
    while (isPunct(this.peek(), '@')) {
      this.next()
      this.next()
      if (isPunct(this.peek(), '(')) this.skipBalanced('(', ')')
    }
  }

  private parseObjectValue(): ValueNode {
    const fields = new Map<string, ValueNode>()

    while (!isPunct(this.peek(), '}')) {
      const key = this.next()

      if (key.kind !== 'name') throw blocked('Invalid object field in GraphQL argument')
      this.expectPunct(':')
      fields.set(key.value, this.parseValue())
    }
    this.expectPunct('}')

    return { kind: 'object', fields }
  }

  private parseValue(): ValueNode {
    const tok = this.next()

    if (isPunct(tok, '$')) {
      const name = this.next()

      if (name.kind !== 'name') throw blocked('Invalid GraphQL variable reference')

      return { kind: 'variable', name: name.value }
    }
    if (tok.kind === 'string') return { kind: 'string' }
    if (isPunct(tok, '{')) return this.parseObjectValue()
    if (isPunct(tok, '[')) {
      while (!isPunct(this.peek(), ']')) this.parseValue()
      this.expectPunct(']')
    }

    return { kind: 'other' }
  }

  private parseArguments(): Map<string, ValueNode> {
    const args = new Map<string, ValueNode>()

    if (!isPunct(this.peek(), '(')) return args
    this.expectPunct('(')
    while (!isPunct(this.peek(), ')')) {
      const name = this.next()

      if (name.kind !== 'name') throw blocked('Invalid argument name in GraphQL mutation')
      this.expectPunct(':')
      args.set(name.value, this.parseValue())
    }
    this.expectPunct(')')

    return args
  }

  private parseMutationField(): StampBinding {
    const first = this.next()

    if (first.kind !== 'name') {
      throw blocked(
        'Fragment spreads and non-field selections are not allowed in non-direct mutations',
      )
    }
    let fieldName = first.value

    if (isPunct(this.peek(), ':')) {
      this.next()
      const real = this.next()

      if (real.kind !== 'name') throw blocked('Invalid alias target in GraphQL mutation')
      fieldName = real.value
    }
    const requiredField = LINEAR_MUTATION_TEXT_FIELD[fieldName]

    if (!requiredField)
      throw blocked(`Linear mutation ${fieldName} cannot run in a non-direct turn`)
    const args = this.parseArguments()

    this.skipDirectives()
    if (isPunct(this.peek(), '{')) this.skipBalanced('{', '}')

    return extractMutationBinding(fieldName, requiredField, args)
  }

  private parseMutationRootSelection(bindings: StampBinding[]): void {
    this.expectPunct('{')
    let count = 0

    while (!isPunct(this.peek(), '}')) {
      bindings.push(this.parseMutationField())
      count += 1
    }
    this.expectPunct('}')
    if (count === 0) throw blocked('Empty GraphQL mutation selection')
  }

  private skipVarDefs(forbidDefaults: boolean): void {
    if (!isPunct(this.peek(), '(')) return
    this.expectPunct('(')
    let depth = 1

    while (depth > 0) {
      const tok = this.next()

      if (isPunct(tok, '(')) depth += 1
      else if (isPunct(tok, ')')) depth -= 1
      else if (forbidDefaults && isPunct(tok, '=')) {
        throw blocked('Default variable values are not allowed in non-direct mutations')
      }
    }
  }

  private parseDefinition(bindings: StampBinding[]): boolean {
    const tok = this.peek()

    if (isPunct(tok, '{')) {
      this.skipBalanced('{', '}')

      return false
    }
    if (tok?.kind !== 'name') throw blocked('Unsupported GraphQL definition')
    const def = this.next().value

    if (def === 'fragment') {
      this.next()
      if (this.next().value !== 'on') throw blocked('Invalid fragment definition')
      this.next()
      this.skipDirectives()
      this.skipBalanced('{', '}')

      return false
    }
    if (def !== 'query' && def !== 'mutation')
      throw blocked(`Unsupported GraphQL operation: ${def}`)
    if (this.peek()?.kind === 'name') this.next()
    this.skipVarDefs(def === 'mutation')
    this.skipDirectives()
    if (def === 'mutation') {
      this.parseMutationRootSelection(bindings)

      return true
    }
    this.skipBalanced('{', '}')

    return false
  }

  private parseDocument(): { hasMutation: boolean; bindings: StampBinding[] } {
    const bindings: StampBinding[] = []
    let hasMutation = false

    while (this.peek()) if (this.parseDefinition(bindings)) hasMutation = true

    return { hasMutation, bindings }
  }

  run = () => this.parseDocument()
}

function applyBinding(
  next: Record<string, unknown>,
  binding: StampBinding,
  stampMd: (v: string) => string,
): void {
  if (binding.kind === 'string') {
    const val = next[binding.varName]

    if (typeof val !== 'string' || !val.trim()) throw blocked(`$${binding.varName} must be text`)
    next[binding.varName] = stampMd(val)

    return
  }
  const obj = next[binding.varName]

  if (typeof obj !== 'object' || obj === null || Array.isArray(obj))
    throw blocked(`Bound variable $${binding.varName} must be an input object`)
  const copy = { ...(obj as Record<string, unknown>) }
  const val = copy[binding.field]

  if (typeof val !== 'string' || !val.trim())
    throw blocked(`Bound variable $${binding.varName}.${binding.field} must be text`)
  copy[binding.field] = stampMd(val)
  next[binding.varName] = copy
}

/** Validates every mutation field in a Linear GraphQL document and stamps its exact bound variable(s). */
export function validateAndStampLinearGraphql(
  query: string,
  variables: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct') return variables
  const parsed = new GraphqlMutationParser(tokenizeGraphql(query)).run()

  if (!parsed.hasMutation) return variables
  const next: Record<string, unknown> = { ...variables }
  const stampMd = (v: string) => appendProvenanceStamp(v, provenance, { format: 'markdown' })

  for (const binding of parsed.bindings) applyBinding(next, binding, stampMd)

  return next
}
