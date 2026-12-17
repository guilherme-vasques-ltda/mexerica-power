// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Strict GraphQL operation selector & mutation-argument validator for Linear provenance (MEP-900).
import { appendProvenanceStamp } from './connector-provenance-format'
import {
  LINEAR_MUTATION_TEXT_FIELD,
  extractMutationBinding,
  graphqlBlocked as blocked,
  tokenizeGraphql,
} from './linear-graphql-lexer'
import { parseGraphqlDocument } from './linear-graphql-parser'

import type { ResolvedProvenance } from './connector-provenance-format'
import type {
  FragmentNode,
  OperationNode,
  SelectionNode,
  StampBinding,
} from './linear-graphql-lexer'

function selectOperation(
  operations: readonly OperationNode[],
  operationName?: string,
): OperationNode {
  const seenNames = new Set<string>()

  for (const op of operations) {
    if (op.name === null && operations.length > 1) {
      throw blocked('Anonymous GraphQL operation must be the only operation in the document')
    }
    if (op.name !== null) {
      if (seenNames.has(op.name)) throw blocked(`Duplicate GraphQL operation name: ${op.name}`)
      seenNames.add(op.name)
    }
  }
  if (!operationName) {
    if (operations.length === 1 && operations[0]) return operations[0]
    throw blocked('operationName is required when a GraphQL document defines multiple operations')
  }
  const match = operations.find((op) => op.name === operationName)

  if (!match) throw blocked(`Unknown GraphQL operationName: ${operationName}`)

  return match
}

function validateSelectionSetFragments(
  selections: readonly SelectionNode[],
  fragments: ReadonlyMap<string, FragmentNode>,
  visiting: Set<string>,
  visited: Set<string>,
  collectedVars?: Set<string>,
): void {
  for (const sel of selections) {
    if (sel.kind === 'field') {
      if (sel.selectionSet) {
        validateSelectionSetFragments(sel.selectionSet, fragments, visiting, visited, collectedVars)
      }
      continue
    }
    if (sel.kind === 'inline_fragment') {
      validateSelectionSetFragments(sel.selectionSet, fragments, visiting, visited, collectedVars)
      continue
    }
    const target = fragments.get(sel.name)

    if (!target) throw blocked(`Unknown GraphQL fragment spread: ${sel.name}`)
    if (visiting.has(sel.name)) throw blocked(`Cyclic GraphQL fragment spread: ${sel.name}`)
    if (visited.has(sel.name)) continue
    if (collectedVars) {
      for (const v of target.usedVars) collectedVars.add(v)
    }
    visiting.add(sel.name)
    validateSelectionSetFragments(target.selectionSet, fragments, visiting, visited, collectedVars)
    visiting.delete(sel.name)
    visited.add(sel.name)
  }
}

function validateAllDocumentFragments(fragments: ReadonlyMap<string, FragmentNode>): void {
  const visited = new Set<string>()

  for (const [name, frag] of fragments) {
    if (visited.has(name)) continue
    const visiting = new Set([name])

    validateSelectionSetFragments(frag.selectionSet, fragments, visiting, visited)
    visited.add(name)
  }
}

function assertDeclaredVariables(op: OperationNode, usedVars: ReadonlySet<string>): void {
  for (const varName of usedVars) {
    if (!op.variables.has(varName)) {
      throw blocked(`Undeclared GraphQL variable: $${varName}`)
    }
  }
}

function extractMutationBindings(op: OperationNode): StampBinding[] {
  if (op.hasVarDefaults) {
    throw blocked('Default variable values are not allowed in non-direct mutations')
  }
  const bindings: StampBinding[] = []

  for (const sel of op.selectionSet) {
    if (sel.kind !== 'field') {
      throw blocked(
        'Fragment spreads and inline fragments are not allowed at the root of non-direct mutations',
      )
    }
    const requiredField = LINEAR_MUTATION_TEXT_FIELD[sel.name]

    if (!requiredField) {
      throw blocked(`Linear mutation ${sel.name} cannot run in a non-direct turn`)
    }
    bindings.push(extractMutationBinding(sel.name, requiredField, sel.args))
  }

  return bindings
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

/**
 * Parses and validates the full GraphQL document first (operations, fragments, cycles,
 * unique definitions, declared variables), selects `operationName`, and enforces
 * write/stamping policy exclusively on the executed operation.
 */
export function validateAndStampLinearGraphql(
  query: string,
  variables: Record<string, unknown>,
  provenance: ResolvedProvenance,
  operationName?: string,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct') return variables
  const doc = parseGraphqlDocument(tokenizeGraphql(query))

  validateAllDocumentFragments(doc.fragments)
  const selected = selectOperation(doc.operations, operationName)
  const usedVars = new Set(selected.usedVars)

  validateSelectionSetFragments(
    selected.selectionSet,
    doc.fragments,
    new Set(),
    new Set(),
    usedVars,
  )
  assertDeclaredVariables(selected, usedVars)
  if (selected.kind === 'query') return variables
  if (selected.kind === 'subscription') {
    throw blocked('GraphQL subscriptions are not allowed in non-direct turns')
  }
  const bindings = extractMutationBindings(selected)
  const next: Record<string, unknown> = { ...variables }
  const stampMd = (v: string) => appendProvenanceStamp(v, provenance, { format: 'markdown' })

  for (const binding of bindings) applyBinding(next, binding, stampMd)

  return next
}
