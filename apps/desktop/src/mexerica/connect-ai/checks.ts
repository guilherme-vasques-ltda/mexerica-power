import type { CompatibleProtocol } from '../compatible-provider-types'
import type { CheckStatus } from './modelCapabilities.ts'

export { keyConflictAt } from './apiKeyIssuer.ts'
export { validModel } from './catalog.ts'

export type ConnectionChecksApi = {
  mexericaModelCheck(input: CheckInput): Promise<CheckResult>
  mexericaModelCheck(input: NativeToolsCheck): Promise<NativeToolsResult>
  mexericaConnectAiProveKey(
    baseUrl: string,
    protocol: CompatibleProtocol,
    key: string,
  ): Promise<{ failure?: { reason: 'key' | 'api'; request: string } } | undefined>
}

export type CheckInput = {
  protocol: CompatibleProtocol
  baseUrl: string
  apiKey: string
} & ({ action: 'list' | 'key' } | { action: 'tools'; model: string })

export type CheckResult = {
  status: Exclude<CheckStatus, 'checking'>
  models?: string[]
}

/**
 * One voluntary proof that a saved conversation's direct Google or Grok connection uses tools on
 * its own route. Only names go out: the Main process holds the key and the address, asks the person
 * to confirm, and sends one synthetic example.
 */
export type NativeToolsCheck = {
  action: 'native-tools'
  teamId: string
  chatId: string
  instanceId: string
  model: string
}

/** `route`: this conversation, connection or model is not open to the proof now. */
export type NativeToolsStatus = 'ok' | 'cancelled' | 'unsupported' | 'route' | 'unreached' | 'api'

export type NativeToolsResult = { status: NativeToolsStatus }
