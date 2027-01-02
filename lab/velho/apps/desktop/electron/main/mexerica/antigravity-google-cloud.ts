import {
  ANTIGRAVITY_GOOGLE_CLOUD_ENABLED,
  ANTIGRAVITY_GOOGLE_CLOUD_UNAVAILABLE,
} from '../../../src/mexerica/availability.ts'
import { parseGoogleCloud } from '../local-runtime/custom-provider-antigravity.ts'

import type { GoogleCloud } from '../local-runtime/custom-provider-antigravity.ts'

/** As the build ships; only a test turns it on, to run the origin's suite. */
export const googleCloudSwitch = { enabled: ANTIGRAVITY_GOOGLE_CLOUD_ENABLED }

/**
 * Antigravity on a Google Cloud project, refused here while it is off: saving one is
 * an error, and one saved before is not applied (the settings file skips what does not parse).
 */
export function allowedGoogleCloud(value: unknown): GoogleCloud {
  if (!googleCloudSwitch.enabled) throw new Error(ANTIGRAVITY_GOOGLE_CLOUD_UNAVAILABLE)

  return parseGoogleCloud(value)
}
