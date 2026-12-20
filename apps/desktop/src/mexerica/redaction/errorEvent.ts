// The window's error reports, cleaned by the rules the server shares (packages/redaction) before
// posthog-js sends them: exceptions and renderer_error events, every property but the project key.
import { redactDeep } from '../../../../../packages/redaction/src/redact.ts'

import type { CaptureResult } from 'posthog-js'

const ERROR_EVENTS = new Set(['$exception', 'renderer_error'])

export function redactErrorEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event || !ERROR_EVENTS.has(event.event)) return event
  const { token, ...rest }: Record<string, unknown> = event.properties

  event.properties = { ...redactDeep(rest), ...(token === undefined ? {} : { token }) }

  return event
}
