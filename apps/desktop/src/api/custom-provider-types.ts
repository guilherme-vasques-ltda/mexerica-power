// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CliLoginProvider } from './device-types.ts'
import type { CustomProviderSaved } from '../mexerica/compatible-provider-types.ts'

/** The agents a custom provider can stand in for: the CLI sign-ins, OpenCode and Antigravity. */
export type CustomProviderAgent = CliLoginProvider | 'opencode' | 'antigravity'
export type { CustomProviderSaved }
/** What Save and Test connection send; no key keeps the stored one. */
export type CustomProviderInput = CustomProviderSaved & { apiKey?: string }

/** One test request to a custom provider (custom-provider.ts in the main process). */
export type CustomProviderCheck =
  | { host: string; reached: false }
  | {
      host: string
      reached: true
      ms: number
      failure?: { reason: 'key' | 'api' | 'unconfirmed'; request: string }
      models?: { answered: number; total: number }
      modelIds?: string[]
    }
