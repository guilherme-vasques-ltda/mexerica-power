import { randomUUID } from 'node:crypto'

import { validateToolResult } from '../../../../shared/mexerica/model-profile/index.ts'
import { validateToolSchema } from '../../../../shared/mexerica/model-profile/tool-schema.ts'

import { matches } from './tool-exchange-contract.ts'

import type {
  Identified,
  ToolCheckpoint,
  ToolDefinition,
  ToolOutcome,
} from './tool-exchange-contract.ts'

export type ToolRecord = {
  envelope: Identified
  definition: ToolDefinition
  args?: unknown
  state: ToolCheckpoint['state']
  result?: { outcome: ToolOutcome; receiptRef: string }
}

export const blocked = () => new Error('Tool exchange rejected')

export function validOutput(definition: unknown): boolean {
  const { output, outputSchema } = definition as { output?: unknown; outputSchema?: unknown }

  if (output !== 'text' && output !== 'json') return false
  if (validateToolSchema(outputSchema, undefined, 'any') === 'invalid-schema') return false
  if (output === 'json') return true
  const schema = outputSchema as { type?: unknown; maxLength?: unknown }

  return schema.type === 'string' && Number.isSafeInteger(schema.maxLength)
}

export function checkpoint({ envelope, state, result }: ToolRecord): ToolCheckpoint {
  if (result)
    return { ...envelope, state: 'completed', next: 'reuse', receiptRef: result.receiptRef }
  if (state === 'unsent') return { ...envelope, state, next: 'revalidate' }
  if (state === 'sent' || state === 'uncertain') return { ...envelope, state, next: 'reconcile' }
  throw blocked()
}

export function requireUnsent({ state }: ToolRecord) {
  if (state !== 'unsent') throw blocked()
}

export function markUncertain(record: ToolRecord) {
  if (record.state === 'sent') record.state = 'uncertain'
}

export function complete(record: ToolRecord, outcome: ToolOutcome): ToolOutcome {
  record.result = { outcome: structuredClone(outcome), receiptRef: randomUUID() }
  record.state = 'completed'
  delete record.args

  return structuredClone(outcome)
}

export function finish(record: ToolRecord, outcome: unknown): ToolOutcome {
  const { definition, envelope, state } = record

  if ((state !== 'sent' && state !== 'uncertain') || !matches(envelope, outcome)) throw blocked()
  const result = outcome as ToolOutcome

  if (result.outcome === 'returned') {
    if (
      result.output !== definition.output ||
      (result.output === 'text' && typeof result.value !== 'string')
    )
      throw blocked()
    if (
      !validateToolResult({
        definition,
        dispatch: { ...envelope.key, state },
        result: {
          ...envelope.key,
          name: definition.name,
          outcome: result.outcome,
          value: result.value,
        },
      }).valid
    )
      throw blocked()

    return complete(record, {
      ...envelope,
      outcome: 'returned',
      output: result.output,
      value: result.value,
    })
  }
  if (
    !['refused', 'failed', 'interrupted'].includes(result.outcome) ||
    'value' in result ||
    'output' in result
  )
    throw blocked()

  return complete(record, { ...envelope, outcome: result.outcome })
}
