// The window's error reports and pageviews, cleaned by the rules the server shares
// (packages/redaction) before posthog-js sends them: every property but the project key. A
// pageview never carries a page title, which can be a conversation, document or sheet name,
// nor the Drive folder a project's shortcut opens (MEP-1608).
import { redactDeep } from '../../../../../packages/redaction/src/redact.ts'

import type { CaptureResult } from 'posthog-js'

const CLEANED_EVENTS = new Set(['$exception', 'renderer_error', '$pageview'])
const DRIVE_FOLDER = /(browse(?::|%3A)folder)(?::|%3A)[^/?#\s]*/gi

function cleanPageview(props: Record<string, unknown>): void {
  delete props.title
  for (const [key, value] of Object.entries(props))
    if (typeof value === 'string') props[key] = value.replace(DRIVE_FOLDER, '$1')
}

export function redactErrorEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event || !CLEANED_EVENTS.has(event.event)) return event
  const { token, ...props }: Record<string, unknown> = event.properties

  if (event.event === '$pageview') cleanPageview(props)
  event.properties = { ...redactDeep(props), ...(token === undefined ? {} : { token }) }

  return event
}
