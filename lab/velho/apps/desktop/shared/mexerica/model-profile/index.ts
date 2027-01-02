// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export { validateProof } from './proof.ts'
export { publishedProfile } from './published.ts'
export { resolveCapability } from './resolve.ts'
export { validateExecutionOptions, validateToolCall, validateToolResult } from './tools.ts'
export { MODEL_PROFILE_SCHEMA_VERSION } from './types.ts'

export type {
  CapabilityClaim,
  CapabilityInput,
  CapabilityProof,
  CapabilityReason,
  CapabilityStatus,
  DeliveryVersion,
  Evidence,
  ModelExecution,
  ModelIdentity,
  ModelObservation,
  ModelProfile,
  ObservationScope,
  Operation,
} from './types.ts'
