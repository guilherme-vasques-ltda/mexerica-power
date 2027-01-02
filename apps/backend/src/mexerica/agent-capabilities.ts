// MEP-2767: the capability table, typed by the server's list of AIs.
import { isOpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

import { AGENT_CAPABILITIES } from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'

import type {
  Capability,
  CapabilityRow,
  Support,
} from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

const TABLE: Record<OpenAbProvider, CapabilityRow> = AGENT_CAPABILITIES

/** An AI that is not named, or not known, is taken to do nothing. */
export function supportOf(provider: string | undefined, capability: Capability): Support {
  return isOpenAbProvider(provider) ? TABLE[provider][capability] : 'none'
}
