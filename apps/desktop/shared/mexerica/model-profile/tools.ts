// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { validateToolSchema } from './tool-schema.ts'

import type { ExecutionFeature, ModelExecution } from './types.ts'

type Reason =
  | 'invalid-call'
  | 'invalid-phase'
  | 'invalid-consent-policy'
  | 'library-changed'
  | 'request-changed'
  | 'consent-required'
  | 'refused'
  | 'paused'
  | 'interrupted'
  | 'already-dispatched'
  | 'dispatch-uncertain'
  | 'not-dispatched'
  | 'result-mismatch'
  | 'invalid-schema'
  | 'invalid-arguments'
  | 'invalid-result'
  | 'unsupported-feature'
  | 'unsupported-effort'
  | 'incompatible-features'
  | 'prohibited-parameter'

export type ToolValidation = Readonly<{ valid: true }> | Readonly<{ valid: false; reason: Reason }>

type ToolDefinition = Readonly<{
  name: string
  libraryRevision: string
  inputSchema: unknown
  outputSchema?: unknown
  consentRequired: boolean
}>

type ToolDispatch = Readonly<{
  callId: string
  libraryRevision: string
  requestRevision: string
  state: 'unsent' | 'sent' | 'uncertain' | 'completed'
}>

type ToolCallInput = Readonly<{
  definition: ToolDefinition
  call: Readonly<{ id: string; name: string; requestRevision: string; arguments: unknown }>
  dispatch: ToolDispatch
  phase: 'ready' | 'paused' | 'interrupted' | 'resumed'
  approval?: Readonly<{
    callId: string
    libraryRevision: string
    requestRevision: string
    decision: 'granted' | 'refused'
  }>
}>

type ToolResultInput = Readonly<{
  definition: ToolDefinition
  dispatch: ToolDispatch
  result: Readonly<{
    callId: string
    name: string
    requestRevision: string
    outcome: 'returned' | 'refused'
    value?: unknown
  }>
}>

function invalid(reason: Reason): ToolValidation {
  return { valid: false, reason }
}

function dispatchBlocker(phase: unknown, state: ToolDispatch['state']): Reason | undefined {
  if (phase === 'paused') return 'paused'
  if (phase === 'interrupted') return 'interrupted'
  if (phase !== 'ready' && phase !== 'resumed') return 'invalid-phase'
  if (state === 'uncertain') return 'dispatch-uncertain'
  if (state !== 'unsent') return 'already-dispatched'
}

function approvalFor({ call, approval, definition }: ToolCallInput) {
  if (
    approval?.callId === call.id &&
    approval.libraryRevision === definition.libraryRevision &&
    approval.requestRevision === call.requestRevision
  )
    return approval.decision
}

function consentBlocker(required: unknown, decision: unknown): Reason | undefined {
  if (typeof required !== 'boolean') return 'invalid-consent-policy'
  if (decision === 'refused') return 'refused'
  if (required && decision !== 'granted') return 'consent-required'
}

export function validateToolCall(input: ToolCallInput): ToolValidation {
  const { definition, call, dispatch, phase } = input

  if (!call.id.trim() || call.id !== dispatch.callId || call.name !== definition.name)
    return invalid('invalid-call')
  if (!definition.libraryRevision || definition.libraryRevision !== dispatch.libraryRevision)
    return invalid('library-changed')
  if (!call.requestRevision || call.requestRevision !== dispatch.requestRevision)
    return invalid('request-changed')
  const blocked = dispatchBlocker(phase, dispatch.state)

  if (blocked) return invalid(blocked)

  const consent = consentBlocker(definition.consentRequired, approvalFor(input))

  if (consent) return invalid(consent)

  const checked = validateToolSchema(definition.inputSchema, call.arguments, 'object')

  if (checked === 'invalid-schema') return invalid('invalid-schema')
  if (checked === 'invalid-value') return invalid('invalid-arguments')

  return { valid: true }
}

export function validateToolResult(input: ToolResultInput): ToolValidation {
  const { definition, dispatch, result } = input

  if (!result.callId.trim() || result.callId !== dispatch.callId || result.name !== definition.name)
    return invalid('result-mismatch')
  if (!definition.libraryRevision || definition.libraryRevision !== dispatch.libraryRevision)
    return invalid('library-changed')
  if (!result.requestRevision || result.requestRevision !== dispatch.requestRevision)
    return invalid('request-changed')
  if (dispatch.state === 'completed') return invalid('already-dispatched')
  if (dispatch.state !== 'sent' && dispatch.state !== 'uncertain') return invalid('not-dispatched')
  const outcome: unknown = result.outcome

  if (outcome === 'refused') return invalid('refused')
  if (outcome !== 'returned') return invalid('invalid-result')

  const checked = validateToolSchema(definition.outputSchema, result.value, 'any')

  if (checked === 'invalid-schema') return invalid('invalid-schema')
  if (checked === 'invalid-value') return invalid('invalid-result')

  return { valid: true }
}

export function validateExecutionOptions(
  input: Readonly<{
    execution: ModelExecution
    effort?: string
    features?: readonly ExecutionFeature[]
    parameters?: readonly string[]
  }>,
): ToolValidation {
  const { execution, effort, features = [], parameters = [] } = input
  const reasoning = execution.reasoning

  if (
    effort !== undefined &&
    (reasoning?.mode !== 'adjustable' || !reasoning.levels.includes(effort))
  )
    return invalid('unsupported-effort')
  if (parameters.some((parameter) => execution.prohibitedParameters?.includes(parameter)))
    return invalid('prohibited-parameter')
  if (
    features.some(
      (feature) =>
        !execution.features?.includes(feature) ||
        (feature === 'reasoning' && (!reasoning || reasoning.mode === 'unsupported')),
    )
  )
    return invalid('unsupported-feature')

  const active = new Set(features)

  if (effort !== undefined || reasoning?.mode === 'fixed') active.add('reasoning')
  if (execution.incompatible?.some(([first, second]) => active.has(first) && active.has(second)))
    return invalid('incompatible-features')

  return { valid: true }
}
