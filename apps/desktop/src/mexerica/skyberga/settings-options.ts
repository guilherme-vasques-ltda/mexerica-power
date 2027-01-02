// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isJevKeyStatus } from '../../../../../packages/skyberga/src/v1.4.ts'

import type { SkybergaSettingsState } from './bridge.ts'

type Loose = Record<string, unknown>

// Optional key status fields besides `keySaved`; absent fields read as false.
export const optionalKeyFields = [
  'openrouterKeySaved',
  'geminiKeySaved',
  'openaiKeySaved',
  'geminiMexericaKeyAvailable',
  'openaiMexericaKeyAvailable',
  'geminiOAuthOnly',
  'openaiOAuthOnly',
] as const
// The person's request to use the key Mexerica already holds, per source. Not part of the key
// status: finding a key never asks for it.
export const reuseField = {
  gemini: 'geminiReuseMexericaKey',
  openai: 'openaiReuseMexericaKey',
} as const
export const reuseFields = Object.values(reuseField)
export const liveKeyFields = ['geminiLiveKeySaved', 'openaiRealtimeKeySaved'] as const
export const STATE_OPTIONAL = [
  ...optionalKeyFields,
  ...reuseFields,
  ...liveKeyFields,
  'windowWatch',
  'cornerBrowser',
  'menuBar',
  'seesWindow',
] as const

type Optional = Pick<SkybergaSettingsState, (typeof STATE_OPTIONAL)[number]>

/** The optional yes/no fields main named, copied one by one. Null when one is not yes or no. */
export function readOptional(value: Loose): Optional | null {
  const named: Record<string, boolean> = {}

  for (const field of STATE_OPTIONAL) {
    if (!Object.hasOwn(value, field)) continue
    const said = value[field]

    if (typeof said !== 'boolean') return null
    named[field] = said
  }
  const status: Loose = { keySaved: value.keySaved }

  for (const field of optionalKeyFields) if (field in named) status[field] = named[field]

  // The contract's own check: a provider is never both "has a key in Mexerica" and "signed in
  // with a subscription only".
  return isJevKeyStatus(status) ? named : null
}
