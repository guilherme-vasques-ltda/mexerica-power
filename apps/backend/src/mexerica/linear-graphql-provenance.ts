// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Strict GraphQL document-wide validator, operation selector & mutation stamper (MEP-900).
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
  ParsedGraphqlDocument,
  SelectionNode,
  StampBinding,
} from './linear-graphql-lexer'

const MAX_EXPANDED_DEPTH = 64

type FragmentSummary = {
  maxDepth: number
  transitiveVars: ReadonlySet<string>
  transitiveFragments: ReadonlySet<string>
}

function addAll(target: Set<string>, items: Iterable<string>): void {
  for (const item of items) target.add(item)
}

function assertDepthBudget(depth: number): void {
  if (depth > MAX_EXPANDED_DEPTH) {
    throw blocked('GraphQL expanded selection depth limit exceeded')
  }
}

function summarizeSelection(
  sel: SelectionNode,
  fragments: ReadonlyMap<string, FragmentNode>,
  visiting: Set<string>,
  cache: Map<string, FragmentSummary>,
  currentDepth: number,
): { depth: number; vars: Iterable<string>; frags: Iterable<string> } {
  if (sel.kind === 'field') {
    if (!sel.selectionSet) return { depth: 1, vars: [], frags: [] }
    const nextDepth = currentDepth + 1

    assertDepthBudget(nextDepth)
    const sub = summarizeSelectionSet(sel.selectionSet, fragments, visiting, cache, nextDepth)

    return { depth: 1 + sub.maxDepth, vars: sub.vars, frags: sub.frags }
  }
  if (sel.kind === 'inline_fragment') {
    const nextDepth = currentDepth + 1

    assertDepthBudget(nextDepth)
    const sub = summarizeSelectionSet(sel.selectionSet, fragments, visiting, cache, nextDepth)

    return { depth: 1 + sub.maxDepth, vars: sub.vars, frags: sub.frags }
  }
  const nextDepth = currentDepth + 1

  assertDepthBudget(nextDepth)
  const summary = summarizeFragment(sel.name, fragments, visiting, cache, nextDepth)

  return {
    depth: 1 + summary.maxDepth,
    vars: summary.transitiveVars,
    frags: [sel.name, ...summary.transitiveFragments],
  }
}

function summarizeSelectionSet(
  selections: readonly SelectionNode[],
  fragments: ReadonlyMap<string, FragmentNode>,
  visiting: Set<string>,
  cache: Map<string, FragmentSummary>,
  currentDepth: number,
): { maxDepth: number; vars: Set<string>; frags: Set<string> } {
  assertDepthBudget(currentDepth)
  let maxDepth = 1
  const vars = new Set<string>()
  const frags = new Set<string>()

  for (const sel of selections) {
    const sub = summarizeSelection(sel, fragments, visiting, cache, currentDepth)

    if (sub.depth > maxDepth) maxDepth = sub.depth
    assertDepthBudget(currentDepth + maxDepth - 1)
    addAll(vars, sub.vars)
    addAll(frags, sub.frags)
  }

  return { maxDepth, vars, frags }
}

function summarizeFragment(
  name: string,
  fragments: ReadonlyMap<string, FragmentNode>,
  visiting: Set<string>,
  cache: Map<string, FragmentSummary>,
  currentDepth: number,
): FragmentSummary {
  assertDepthBudget(currentDepth)
  const cached = cache.get(name)

  if (cached) {
    assertDepthBudget(currentDepth + cached.maxDepth - 1)

    return cached
  }
  const target = fragments.get(name)

  if (!target) throw blocked(`Unknown GraphQL fragment spread: ${name}`)
  if (visiting.has(name)) throw blocked(`Cyclic GraphQL fragment spread: ${name}`)
  visiting.add(name)
  const sub = summarizeSelectionSet(target.selectionSet, fragments, visiting, cache, currentDepth)

  visiting.delete(name)
  addAll(sub.vars, target.usedVars)
  const summary: FragmentSummary = {
    maxDepth: sub.maxDepth,
    transitiveVars: sub.vars,
    transitiveFragments: sub.frags,
  }

  cache.set(name, summary)

  return summary
}

function validateOperationVariables(op: OperationNode, opUsedVars: ReadonlySet<string>): void {
  for (const v of opUsedVars) {
    if (!op.variables.has(v)) throw blocked(`Undeclared GraphQL variable: $${v}`)
  }
  for (const v of op.variables) {
    if (!opUsedVars.has(v)) throw blocked(`Unused GraphQL variable: $${v}`)
  }
}

function assertUniqueOperationName(
  op: OperationNode,
  totalOps: number,
  seenOpNames: Set<string>,
): void {
  if (op.name === null) {
    if (totalOps > 1) {
      throw blocked('Anonymous GraphQL operation must be the only operation in the document')
    }

    return
  }
  if (seenOpNames.has(op.name)) throw blocked(`Duplicate GraphQL operation name: ${op.name}`)
  seenOpNames.add(op.name)
}

/**
 * Validates the entire GraphQL document per GraphQL Sept 2025 executable validation rules:
 * unique operation names, lone anonymous op, acyclic/defined fragments, bounded expanded depth,
 * All Variable Uses Defined, All Variables Used, and No Unused Fragments.
 */
function validateDocument(doc: ParsedGraphqlDocument): void {
  const seenOpNames = new Set<string>()
  const cache = new Map<string, FragmentSummary>()
  const usedFragments = new Set<string>()

  for (const fragName of doc.fragments.keys()) {
    summarizeFragment(fragName, doc.fragments, new Set(), cache, 1)
  }
  for (const op of doc.operations) {
    assertUniqueOperationName(op, doc.operations.length, seenOpNames)
    const sub = summarizeSelectionSet(op.selectionSet, doc.fragments, new Set(), cache, 1)
    const opUsedVars = new Set(op.usedVars)

    addAll(opUsedVars, sub.vars)
    addAll(usedFragments, sub.frags)
    validateOperationVariables(op, opUsedVars)
  }
  for (const fragName of doc.fragments.keys()) {
    if (!usedFragments.has(fragName)) throw blocked(`Unused GraphQL fragment: ${fragName}`)
  }
}

function selectOperation(
  operations: readonly OperationNode[],
  operationName?: string,
): OperationNode {
  if (!operationName) {
    if (operations.length === 1 && operations[0]) return operations[0]
    throw blocked('operationName is required when a GraphQL document defines multiple operations')
  }
  const match = operations.find((op) => op.name === operationName)

  if (!match) throw blocked(`Unknown GraphQL operationName: ${operationName}`)

  return match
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
 * Parses and validates the entire GraphQL document first, selects `operationName`,
 * and enforces write/stamping policy exclusively on the executed operation.
 */
export function validateAndStampLinearGraphql(
  query: string,
  variables: Record<string, unknown>,
  provenance: ResolvedProvenance,
  operationName?: string,
): Record<string, unknown> {
  const doc = parseGraphqlDocument(tokenizeGraphql(query))

  validateDocument(doc)
  const selected = selectOperation(doc.operations, operationName)

  if (provenance.kind === 'owner_direct') return variables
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
