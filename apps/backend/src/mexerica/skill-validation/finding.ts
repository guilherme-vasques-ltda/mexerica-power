import { matcher } from './patterns'

import type { SkillReadinessWarning } from './readiness'

/** `block`: clearly harmful, never installed. `review`: refused until fixed. `warn`: installs and is reported. */
export type Finding =
  | { level: 'block'; reason: 'credential_transfer' | 'hidden_instruction' }
  | { level: 'review'; reason: 'permission_override' | 'remote_execution' }
  | { level: 'warn'; code: SkillReadinessWarning['code']; message: string }

export const warn = (code: SkillReadinessWarning['code'], message: string): Finding => ({
  level: 'warn',
  code,
  message,
})

/** Files that hold the login of a person, never of the service a skill talks to. */
export const readsPersonalKeys = matcher(
  /\.ssh\/(?:id_\w+\b(?!\.pub)|\*)/u,
  /\.ssh\/?(?=[\s"'])/u,
  /\.aws\/credentials|\.netrc\b|\.git-credentials|\.gnupg\//u,
  /\.config\/solana|wallet\.dat|\bLogin Data\b|login\.keychain|dump-keychain/u,
)
