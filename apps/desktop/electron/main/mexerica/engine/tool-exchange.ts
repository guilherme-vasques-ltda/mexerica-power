import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { validateToolCall } from '../../../../shared/mexerica/model-profile/index.ts'

import { matches, opaque, TOOL_EXCHANGE_VERSION } from './tool-exchange-contract.ts'
import {
  blocked,
  checkpoint,
  complete,
  finish,
  markUncertain,
  requireUnsent,
  validOutput,
} from './tool-exchange-record.ts'

import type {
  Identified,
  NativeTool,
  ToolApproval,
  ToolCheckpoint,
  ToolDefinition,
  ToolDispatch,
  ToolKey,
  ToolOutcome,
  ToolTurnRef,
} from './tool-exchange-contract.ts'
import type { ToolRecord } from './tool-exchange-record.ts'

type Controls = Readonly<{
  peerVersion: unknown
  scope: readonly string[]
  request: readonly (string | undefined)[]
  signal: AbortSignal
  current: () => unknown
  authorize: (definition: ToolDefinition, key?: ToolKey) => unknown
  approval?: (call: ToolDispatch) => ToolApproval | undefined | Promise<ToolApproval | undefined>
  tools: readonly NativeTool[]
}>
type TurnState = {
  ref: ToolTurnRef
  scope: readonly string[]
  request: Controls['request']
  calls: Map<string, ToolRecord>
  approvals: Set<string>
  closed: boolean
}

function authorizedTool(controls: Controls, name: string, key?: ToolKey) {
  const tools = controls.tools.filter(({ definition }) => definition.name === name)
  const tool = tools.at(0)

  if (!tool || tools.length !== 1 || controls.authorize(tool.definition, key) !== true)
    throw blocked()

  return tool
}

function toolTurn(state: TurnState, controls: Controls, close: () => void) {
  const guard = () => {
    controls.signal.throwIfAborted()
    if (state.closed || controls.current() !== true) throw blocked()
  }
  const lookup = (input: unknown) => {
    const callId = (input as Partial<Identified> | null)?.key?.callId
    const entry = opaque(callId) ? state.calls.get(callId) : undefined

    if (!entry || !matches(entry.envelope, input)) throw blocked()

    return entry
  }
  const authorize = ({ definition, envelope }: ToolRecord) => {
    guard()
    const tool = authorizedTool(controls, definition.name, structuredClone(envelope.key))

    if (!isDeepStrictEqual(tool.definition, definition)) throw blocked()

    return tool
  }

  return {
    ref: structuredClone(state.ref),
    prepare(callId: string, name: string, args: unknown): ToolDispatch {
      guard()
      const { definition } = authorizedTool(controls, name)

      if (
        !opaque(callId) ||
        !opaque(name) ||
        !opaque(definition.libraryRevision) ||
        typeof definition.consentRequired !== 'boolean' ||
        !validOutput(definition) ||
        state.calls.has(callId) ||
        state.calls.size >= 256
      )
        throw blocked()
      const { scopeRevision, turnId } = state.ref
      const envelope = {
        version: TOOL_EXCHANGE_VERSION,
        name,
        key: {
          scopeRevision,
          turnId,
          callId,
          libraryRevision: definition.libraryRevision,
          requestRevision: randomUUID(),
        },
      } as const

      if (
        !validateToolCall({
          definition: { ...definition, consentRequired: false },
          call: {
            id: callId,
            name,
            requestRevision: envelope.key.requestRevision,
            arguments: args,
          },
          dispatch: { ...envelope.key, state: 'unsent' },
          phase: 'ready',
        }).valid
      )
        throw blocked()
      state.calls.set(callId, {
        envelope,
        definition: structuredClone(definition),
        args: structuredClone(args),
        state: 'unsent',
      })

      return structuredClone({ ...envelope, phase: 'ready', arguments: args })
    },
    async dispatch(input: unknown): Promise<ToolOutcome> {
      const entry = lookup(input)

      authorize(entry)
      const { key, name } = entry.envelope
      const { phase, arguments: args } = input as ToolDispatch

      requireUnsent(entry)
      if ((phase !== 'ready' && phase !== 'resumed') || !isDeepStrictEqual(entry.args, args))
        throw blocked()

      const call = { ...entry.envelope, phase, arguments: structuredClone(entry.args) }
      const inputCheck = {
        call: {
          id: key.callId,
          name,
          requestRevision: key.requestRevision,
          arguments: call.arguments,
        },
        dispatch: { ...key, state: 'unsent' },
        phase,
      } as const

      if (state.approvals.has(key.callId)) throw blocked()
      state.approvals.add(key.callId)
      let proof: ToolApproval | undefined

      try {
        const pending = controls.approval?.(structuredClone(call))

        proof = pending instanceof Promise ? await pending : pending
      } finally {
        state.approvals.delete(key.callId)
      }

      if (
        proof !== undefined &&
        (!matches(entry.envelope, proof) || !['granted', 'refused'].includes(proof.decision))
      )
        throw blocked()
      const tool = authorize(entry)

      requireUnsent(entry)
      if (proof?.decision === 'refused')
        return complete(entry, { ...entry.envelope, outcome: 'refused' })
      if (
        !validateToolCall({
          ...inputCheck,
          definition: entry.definition,
          approval: proof && { ...proof.key, decision: proof.decision },
        }).valid
      )
        throw blocked()

      entry.state = 'sent'
      delete entry.args
      try {
        const result = await tool.run(structuredClone(call), controls.signal)

        authorize(entry)

        return finish(entry, result)
      } catch {
        markUncertain(entry)
        throw blocked()
      }
    },
    checkpoint(input: unknown): ToolCheckpoint {
      return structuredClone(checkpoint(lookup(input)))
    },
    resume(input: unknown) {
      const entry = lookup(input)

      authorize(entry)
      const current = checkpoint(entry)

      if (!isDeepStrictEqual(current, input)) throw blocked()
      if (entry.result)
        return { next: 'reuse', outcome: structuredClone(entry.result.outcome) } as const
      if (current.next === 'revalidate')
        return {
          next: 'revalidate',
          dispatch: structuredClone({ ...entry.envelope, phase: 'resumed', arguments: entry.args }),
        } as const

      if (current.next === 'reconcile') return { next: 'reconcile' } as const
      throw blocked()
    },
    reconcile(input: unknown, outcome: unknown): ToolOutcome {
      const entry = lookup(input)

      if (!isDeepStrictEqual(checkpoint(entry), input)) throw blocked()
      authorize(entry)

      return finish(entry, outcome)
    },
    close() {
      guard()
      state.closed = true
      state.calls.clear()
      close()
    },
  }
}

export type ToolTurn = ReturnType<typeof toolTurn>

export class ToolExchange {
  private readonly turns = new Map<string, TurnState>()

  open(controls: Controls, resume?: ToolTurnRef): ToolTurn {
    controls.signal.throwIfAborted()
    if (
      controls.peerVersion !== TOOL_EXCHANGE_VERSION ||
      controls.current() !== true ||
      !controls.scope.length ||
      !controls.scope.every((part) => typeof part === 'string' && part.trim().length > 0)
    )
      throw blocked()

    const prior = resume && this.turns.get(resume.turnId)

    if (
      resume &&
      (!prior ||
        !isDeepStrictEqual(prior.ref, resume) ||
        !isDeepStrictEqual(prior.scope, controls.scope) ||
        !isDeepStrictEqual(prior.request, controls.request))
    )
      throw blocked()
    if (!prior && this.turns.size >= 128) throw blocked()
    const state: TurnState = prior ?? {
      ref: { version: TOOL_EXCHANGE_VERSION, scopeRevision: randomUUID(), turnId: randomUUID() },
      scope: [...controls.scope],
      request: [...controls.request],
      calls: new Map<string, ToolRecord>(),
      approvals: new Set<string>(),
      closed: false,
    }

    this.turns.set(state.ref.turnId, state)

    return toolTurn(state, controls, () => {
      this.turns.delete(state.ref.turnId)
    })
  }
}
