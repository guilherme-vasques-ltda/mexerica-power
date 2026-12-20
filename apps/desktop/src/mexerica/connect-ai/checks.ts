import type { CompatibleProtocol } from '../compatible-provider-types'
import type { CheckStatus } from './modelCapabilities.ts'

export { keyConflictAt } from './apiKeyIssuer.ts'
export { validModel } from './catalog.ts'

export type ConnectionChecksApi = {
  mexericaModelCheck(input: CheckInput): Promise<CheckResult>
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
