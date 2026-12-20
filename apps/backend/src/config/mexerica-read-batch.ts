import { isAbsolute } from 'node:path'

import { bool, optional } from './env'

export const readBatchLimits = {
  calls: 30,
  resourcesPerCall: 1000,
  timeoutMs: 60_000,
  addressSpace: 64_000_000,
} as const

export function readBatchConfig(nodeEnv?: string) {
  if (nodeEnv !== 'test' || !bool('MEXERICA_READ_BATCH_TEST_ENABLED', false)) return
  const binary = optional('MEXERICA_READ_BATCH_TEST_BINARY')
  const grant = optional('MEXERICA_READ_BATCH_TEST_GRANT')?.split(',')
  const [teamId, userId, sessionId, turnKey] = grant ?? []

  if (
    !binary ||
    !isAbsolute(binary) ||
    grant?.length !== 4 ||
    !teamId ||
    !userId ||
    !sessionId ||
    !turnKey ||
    ![teamId, userId].every((v) => /^[a-f\d]{24}$/u.test(v)) ||
    ![sessionId, turnKey].every((v) => /^[a-zA-Z\d_./:-]{1,128}$/u.test(v))
  )
    return

  return { binary, teamId, userId, sessionId, turnKey }
}
