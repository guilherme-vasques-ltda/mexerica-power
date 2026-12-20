// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const MODEL_PROFILE_SCHEMA_VERSION = 1

export type Operation =
  | 'chat'
  | 'describe'
  | 'document'
  | 'transcribe'
  | 'speak'
  | 'live'
  | 'generate'
  | 'edit'
  | 'extend'
  | 'search'
  | 'classify'
  | 'embed'
  | 'batch'
  | 'tools'

export type ModelIdentity = Readonly<{
  provider: string
  channel: string
  model: string
  operation: Operation
}>

export type Evidence = Readonly<{
  kind:
    'publication' | 'catalog' | 'authorization' | 'proof' | 'implementation' | 'policy' | 'choice'
  reference: string
  observedAt: string
}>

export type CapabilityStatus = 'yes' | 'no' | 'unknown' | 'conditional'
export type CapabilityClaim = Readonly<{
  status: CapabilityStatus
  evidence: readonly Evidence[]
  consentRequired?: boolean
}>

type ModelAlias = {
  id: string
  validFrom?: string
  validUntil?: string
}

export type Modality = 'text' | 'image' | 'audio' | 'video' | 'document' | 'data' | 'vector'
type MediaPart = {
  modality: Modality
  via: 'native' | 'hosted-tool' | 'local-transform' | 'produced-attachment'
  required: boolean
  mimeTypes?: readonly string[]
  maxBytes?: number
  maxCount?: number
  maxDurationMs?: number
  maxResolution?: Readonly<{ width: number; height: number }>
  maxPages?: number
  maxChannels?: number
  coverage?: 'full' | 'partial'
}

type OperationIO = {
  inputs: readonly (readonly Readonly<MediaPart>[])[]
  outputs: readonly (readonly Readonly<MediaPart>[])[]
}

export type ExecutionFeature =
  | 'local-functions'
  | 'forced-tool'
  | 'parallel-tools'
  | 'strict-schema'
  | 'citations'
  | 'web-search'
  | 'x-search'
  | 'file-search'
  | 'url-reading'
  | 'code'
  | 'image'
  | 'reasoning'

export type ModelExecution = Readonly<{
  protocol: string
  minimumVersion?: string
  systemInstruction?: 'supported' | 'unsupported' | 'required'
  examples?: readonly string[]
  streaming?: boolean
  interruption?: boolean
  resumption?: boolean
  preserve?: readonly string[]
  features?: readonly ExecutionFeature[]
  incompatible?: readonly (readonly [ExecutionFeature, ExecutionFeature])[]
  reasoning?:
    | { mode: 'unsupported' | 'fixed' }
    | { mode: 'adjustable'; levels: readonly string[]; defaultLevel?: string }
  prohibitedParameters?: readonly string[]
}>

type ModelLimits = {
  context?: Readonly<{
    window: { kind: 'shared'; tokens: number } | { kind: 'separate' }
    maxInput?: number
    maxOutput?: number
    reserveOutput?: number
    reserveReasoning?: number
    reserveTools?: number
    localCap?: number
  }>
  cache?: Readonly<{
    read?: boolean
    write?: boolean
    minimumTokens?: number
    validityMs?: number
    retentionMs?: number
  }>
  frequency?: readonly Readonly<{ unit: string; count: number; periodMs: number }>[]
  tariff?: ModelTariffReference
}

export type ModelTariffReference = Readonly<{
  reference: string
  revision: string
  effectiveAt: string
  region?: string
  operation: Operation
  tier?: string
  unit: string
  currency: string
}>

export type ModelUsage = Readonly<{
  kind: 'estimated' | 'measured'
  amount: number
  unit: string
}>

export type ModelProfile = Readonly<{
  schemaVersion: typeof MODEL_PROFILE_SCHEMA_VERSION
  identity: ModelIdentity
  canonicalModel?: string
  revision: string
  displayName: string
  reviewedAt: string
  published: CapabilityClaim
  fieldSources?: Readonly<Partial<Record<string, readonly Evidence[]>>>
  aliases?: readonly Readonly<ModelAlias>[]
  stage?: 'preview' | 'active' | 'deprecated' | 'retired'
  suggestedReplacement?: ModelIdentity
  withdrawals?: readonly Readonly<{ effectiveAt: string; region?: string }>[]
  io?: Readonly<OperationIO>
  execution?: ModelExecution
  limits?: Readonly<ModelLimits>
}>

export type ObservationScope = Readonly<{
  team: string
  person: string
  target: Readonly<{ kind: 'device' | 'server'; reference: string }>
  binding: string
  bindingRevision: string
  credentialRevision: string
  termsRevision: string
}>

export type DeliveryVersion = Readonly<{
  server?: string
  client: string
  adapter: string
  session: string
}>

export type CapabilityProof = Readonly<{
  schemaVersion: typeof MODEL_PROFILE_SCHEMA_VERSION
  identity: ModelIdentity
  scope: ObservationScope
  delivery: DeliveryVersion
  observedAt: string
  expiresAt: string
  kind: 'operation' | 'legacy-text-chat' | 'tool-call'
  outcome: 'supported' | 'unsupported' | 'inconclusive'
  reference: string
  cost: 'free' | 'paid' | 'unknown'
  consent?: 'granted' | 'refused'
}>

export type ModelObservation = Readonly<{
  schemaVersion: typeof MODEL_PROFILE_SCHEMA_VERSION
  identity: ModelIdentity
  scope: ObservationScope
  observedAt: string
  expiresAt: string
  ids?: Readonly<{ selected?: string; sent?: string; returned?: string }>
  catalog?: Readonly<{
    completeness: 'complete' | 'partial'
    presence: 'listed' | 'absent' | 'unknown'
    evidence: readonly Evidence[]
  }>
  access?: Readonly<{
    type: 'api-key' | 'subscription' | 'login' | 'managed' | 'bridge'
    purpose?: string
    payer?: string
    project?: string
    region?: string
    dataRegime?: string
    grants?: readonly string[]
  }>
  revokedAt?: string
  authorization: CapabilityClaim
  advertised?: CapabilityClaim
  proofs?: readonly CapabilityProof[]
}>

export type CapabilityReason =
  | 'supported'
  | 'legacy-text-proven'
  | 'retired'
  | 'revoked'
  | 'unlisted'
  | 'identity-conflict'
  | 'retirement-region-unknown'
  | 'retirement-date-invalid'
  | 'revocation-date-invalid'
  | 'published-denied'
  | 'account-denied'
  | 'advertised-denied'
  | 'implementation-denied'
  | 'policy-denied'
  | 'choice-denied'
  | 'proof-denied'
  | 'publication-unknown'
  | 'advertised-unknown'
  | 'account-unknown'
  | 'implementation-unknown'
  | 'policy-unknown'
  | 'choice-unknown'
  | 'proof-required'
  | 'consent-required'
  | 'published-conditional'
  | 'account-conditional'
  | 'advertised-conditional'
  | 'implementation-conditional'
  | 'policy-conditional'
  | 'choice-conditional'

export type EffectiveCapability = Readonly<{
  identity: ModelIdentity
  status: CapabilityStatus
  reason: CapabilityReason
  evidence: readonly Evidence[]
  consentRequired: boolean
  delivery: DeliveryVersion
  alternative?: ModelIdentity
}>

export type CapabilityInput = Readonly<{
  identity: ModelIdentity
  profile?: ModelProfile
  observation?: ModelObservation
  scope: ObservationScope
  delivery: DeliveryVersion
  implementation?: CapabilityClaim
  policy?: CapabilityClaim
  choice?: CapabilityClaim
  now: string
  request?: 'text-only'
}>

export type ResolveCapabilityInput = CapabilityInput & Readonly<{ alternative?: CapabilityInput }>
