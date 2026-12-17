// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Strict recursive-descent GraphQL executable-document AST parser (MEP-900).
import { graphqlBlocked as blocked } from './linear-graphql-lexer'

import type {
  FragmentNode,
  GraphqlToken,
  ParsedGraphqlDocument,
  SelectionNode,
  ValueNode,
} from './linear-graphql-lexer'

const MAX_DEPTH = 64
const isPunct = (tok: GraphqlToken | undefined, val: string) =>
  tok?.kind === 'punct' && tok.value === val

const NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/u

class GraphqlDocumentParser {
  private pos = 0
  private depth = 0
  private currentUsedVars = new Set<string>()

  constructor(private readonly tokens: readonly GraphqlToken[]) {}

  private withDepth<T>(fn: () => T): T {
    this.depth += 1
    if (this.depth > MAX_DEPTH) throw blocked('GraphQL nesting depth limit exceeded')
    try {
      return fn()
    } finally {
      this.depth -= 1
    }
  }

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
    if (!isPunct(this.next(), p)) throw blocked(`Expected '${p}' in GraphQL`)
  }

  private expectName(context: string): string {
    const tok = this.next()

    if (tok.kind !== 'name') throw blocked(`Expected identifier in GraphQL ${context}`)

    return tok.value
  }

  private parseType(): void {
    this.withDepth(() => {
      if (isPunct(this.peek(), '[')) {
        this.next()
        this.parseType()
        this.expectPunct(']')
      } else {
        this.expectName('type')
      }
      if (isPunct(this.peek(), '!')) this.next()
    })
  }

  private parseObjectValue(allowVar: boolean): ValueNode {
    return this.withDepth(() => {
      const fields = new Map<string, ValueNode>()

      while (!isPunct(this.peek(), '}')) {
        const key = this.expectName('input object field')

        if (fields.has(key)) throw blocked(`Duplicate GraphQL input object field: ${key}`)
        this.expectPunct(':')
        fields.set(key, this.parseValue(allowVar))
      }
      this.expectPunct('}')

      return { kind: 'object', fields }
    })
  }

  private parseValue(allowVar: boolean): ValueNode {
    const tok = this.next()

    if (isPunct(tok, '$')) {
      if (!allowVar) throw blocked('Variables are not allowed in constant GraphQL values')
      const name = this.expectName('variable reference')

      this.currentUsedVars.add(name)

      return { kind: 'variable', name }
    }
    if (tok.kind === 'string') return { kind: 'string' }
    if (tok.kind === 'number') {
      if (!NUMBER_PATTERN.test(tok.value)) throw blocked(`Invalid GraphQL number: ${tok.value}`)

      return { kind: 'other' }
    }
    if (tok.kind === 'name') return { kind: 'other' }
    if (isPunct(tok, '{')) return this.parseObjectValue(allowVar)
    if (isPunct(tok, '[')) {
      return this.withDepth(() => {
        while (!isPunct(this.peek(), ']')) this.parseValue(allowVar)
        this.expectPunct(']')

        return { kind: 'other' }
      })
    }
    throw blocked(`Unexpected token in GraphQL value: ${tok.value}`)
  }

  private parseArguments(allowVar: boolean): Map<string, ValueNode> {
    const args = new Map<string, ValueNode>()

    if (!isPunct(this.peek(), '(')) return args
    this.expectPunct('(')
    if (isPunct(this.peek(), ')')) throw blocked('Empty GraphQL argument list')
    while (!isPunct(this.peek(), ')')) {
      const name = this.expectName('argument')

      if (args.has(name)) throw blocked(`Duplicate GraphQL argument: ${name}`)
      this.expectPunct(':')
      args.set(name, this.parseValue(allowVar))
    }
    this.expectPunct(')')

    return args
  }

  private parseDirectives(allowVar: boolean): void {
    while (isPunct(this.peek(), '@')) {
      this.next()
      this.expectName('directive')
      this.parseArguments(allowVar)
    }
  }

  private parseVariableDefinitions(): { variables: Set<string>; hasDefaults: boolean } {
    const variables = new Set<string>()

    if (!isPunct(this.peek(), '(')) return { variables, hasDefaults: false }
    this.expectPunct('(')
    if (isPunct(this.peek(), ')')) throw blocked('Empty GraphQL variable definitions')
    let hasDefaults = false

    while (!isPunct(this.peek(), ')')) {
      this.expectPunct('$')
      const varName = this.expectName('variable definition')

      if (variables.has(varName)) throw blocked(`Duplicate GraphQL variable: $${varName}`)
      variables.add(varName)
      this.expectPunct(':')
      this.parseType()
      if (isPunct(this.peek(), '=')) {
        this.next()
        this.parseValue(false)
        hasDefaults = true
      }
      this.parseDirectives(false)
    }
    this.expectPunct(')')

    return { variables, hasDefaults }
  }

  private parseSpread(): SelectionNode {
    this.next()
    const next = this.peek()

    if (next?.kind === 'name' && next.value !== 'on') {
      const name = this.next().value

      this.parseDirectives(true)

      return { kind: 'fragment_spread', name }
    }
    if (next?.kind === 'name' && next.value === 'on') {
      this.next()
      this.expectName('type condition')
    }
    this.parseDirectives(true)

    return { kind: 'inline_fragment', selectionSet: this.parseSelectionSet() }
  }

  private parseField(): SelectionNode {
    let name = this.expectName('field')

    if (isPunct(this.peek(), ':')) {
      this.next()
      name = this.expectName('aliased field')
    }
    const args = this.parseArguments(true)

    this.parseDirectives(true)
    const selectionSet = isPunct(this.peek(), '{') ? this.parseSelectionSet() : undefined

    return { kind: 'field', name, args, ...(selectionSet ? { selectionSet } : {}) }
  }

  private parseSelectionSet(): SelectionNode[] {
    return this.withDepth(() => {
      this.expectPunct('{')
      const selections: SelectionNode[] = []

      while (!isPunct(this.peek(), '}')) {
        selections.push(isPunct(this.peek(), '...') ? this.parseSpread() : this.parseField())
      }
      this.expectPunct('}')
      if (selections.length === 0) throw blocked('Empty GraphQL selection set')

      return selections
    })
  }

  private parseFragmentDefinition(fragments: Map<string, FragmentNode>): void {
    const name = this.expectName('fragment name')

    if (name === 'on') throw blocked('Fragment cannot be named "on"')
    if (fragments.has(name)) throw blocked(`Duplicate GraphQL fragment: ${name}`)
    if (this.expectName('fragment type condition') !== 'on') {
      throw blocked('Expected "on" in GraphQL fragment definition')
    }
    this.expectName('fragment target type')
    const usedVars = new Set<string>()

    this.currentUsedVars = usedVars
    this.parseDirectives(true)
    fragments.set(name, { selectionSet: this.parseSelectionSet(), usedVars })
  }

  private parseDefinition(doc: ParsedGraphqlDocument): void {
    const tok = this.peek()
    const usedVars = new Set<string>()

    this.currentUsedVars = usedVars
    if (isPunct(tok, '{')) {
      doc.operations.push({
        kind: 'query',
        name: null,
        variables: new Set(),
        usedVars,
        hasVarDefaults: false,
        selectionSet: this.parseSelectionSet(),
      })

      return
    }
    const def = this.expectName('definition')

    if (def === 'fragment') {
      this.parseFragmentDefinition(doc.fragments)

      return
    }
    if (def !== 'query' && def !== 'mutation' && def !== 'subscription') {
      throw blocked(`Unsupported GraphQL definition: ${def}`)
    }
    const name = this.peek()?.kind === 'name' ? this.next().value : null
    const { variables, hasDefaults } = this.parseVariableDefinitions()

    this.parseDirectives(true)
    doc.operations.push({
      kind: def,
      name,
      variables,
      usedVars,
      hasVarDefaults: hasDefaults,
      selectionSet: this.parseSelectionSet(),
    })
  }

  run(): ParsedGraphqlDocument {
    const doc: ParsedGraphqlDocument = { operations: [], fragments: new Map() }

    while (this.peek()) this.parseDefinition(doc)
    if (doc.operations.length === 0) {
      throw blocked('GraphQL document contains no executable operation')
    }

    return doc
  }
}

export const parseGraphqlDocument = (tokens: readonly GraphqlToken[]): ParsedGraphqlDocument =>
  new GraphqlDocumentParser(tokens).run()
