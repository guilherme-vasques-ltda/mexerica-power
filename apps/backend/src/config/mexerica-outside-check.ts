import { bool, boundedInt } from './env'

/**
 * The optional check of outside text by a model, on each person's own Gemini and OpenAI keys
 * (MEP-1744). The server offers it unless `MEXERICA_OUTSIDE_CHECK` is false, and nothing is sent
 * until a person turns it on.
 */
export type MexericaOutsideCheckSettings = {
  enabled: boolean
  /** Texts checked per person per day (UTC), so a Bot in a loop cannot spend their key. */
  readsPerDay: number
  /** Of those, how many may also go to the second model. */
  doubtsPerDay: number
}

export function mexericaOutsideCheckConfig(): MexericaOutsideCheckSettings {
  return {
    enabled: bool('MEXERICA_OUTSIDE_CHECK', true),
    readsPerDay: boundedInt('MEXERICA_OUTSIDE_CHECK_READS_PER_DAY', 2000, { min: 1, max: 100_000 }),
    doubtsPerDay: boundedInt('MEXERICA_OUTSIDE_CHECK_DOUBTS_PER_DAY', 200, { min: 1, max: 10_000 }),
  }
}
