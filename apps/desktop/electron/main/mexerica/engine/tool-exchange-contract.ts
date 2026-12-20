export const TOOL_EXCHANGE_VERSION = 1
type Version = typeof TOOL_EXCHANGE_VERSION
type Phase = 'ready' | 'paused' | 'interrupted' | 'resumed'

export type ToolTurnRef = Readonly<{ version: Version; scopeRevision: string; turnId: string }>
export type ToolKey = Readonly<
  Omit<ToolTurnRef, 'version'> & {
    callId: string
    libraryRevision: string
    requestRevision: string
  }
>
export type Identified = Readonly<{ version: Version; key: ToolKey; name: string }>

export type ToolDefinition = Readonly<{
  name: string
  libraryRevision: string
  inputSchema: unknown
  consentRequired: boolean
}> &
  (
    | Readonly<{
        output: 'text'
        outputSchema: Readonly<{ type: 'string'; maxLength: number; minLength?: number }>
      }>
    | Readonly<{ output: 'json'; outputSchema: unknown }>
  )
export type ToolDispatch = Identified & Readonly<{ phase: Phase; arguments: unknown }>
export type ToolApproval = Identified & Readonly<{ decision: 'granted' | 'refused' }>
export type ToolOutcome = Identified &
  (
    | Readonly<{ outcome: 'returned'; output: 'text' | 'json'; value: unknown }>
    | Readonly<{ outcome: 'refused' | 'failed' | 'interrupted'; value?: never }>
  )
export type ToolCheckpoint = Identified &
  (
    | Readonly<{ state: 'unsent'; next: 'revalidate' }>
    | Readonly<{ state: 'sent' | 'uncertain'; next: 'reconcile' }>
    | Readonly<{ state: 'completed'; next: 'reuse'; receiptRef: string }>
  )
export type NativeTool = Readonly<{
  definition: ToolDefinition
  run: (call: ToolDispatch, signal: AbortSignal) => Promise<ToolOutcome>
}>

const fields = ['scopeRevision', 'turnId', 'callId', 'libraryRevision', 'requestRevision'] as const

export const opaque = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/u.test(value)

export function matches(expected: Identified, input: unknown): input is Identified {
  if (!input || typeof input !== 'object') return false
  const { version, name, key } = input as Record<string, unknown>

  return (
    version === TOOL_EXCHANGE_VERSION &&
    name === expected.name &&
    typeof key === 'object' &&
    key !== null &&
    fields.every((field) => {
      const value = (key as Record<string, unknown>)[field]

      return opaque(value) && value === expected.key[field]
    })
  )
}
