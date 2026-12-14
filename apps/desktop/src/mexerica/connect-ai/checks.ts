import type { CompatibleProtocol } from '../compatible-provider-types'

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
  status: 'ok' | 'key' | 'unreached' | 'api' | 'unverified' | 'unsupported' | 'cancelled'
  models?: string[]
}

export const validModel = (model: unknown): model is string =>
  typeof model === 'string' && /^[\w.:/@[\]-]{1,200}$/u.test(model)
