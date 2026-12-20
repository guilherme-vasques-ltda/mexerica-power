import { boundedResult } from './composio-action-parts'
import { sanitizeMailResult } from './mail-sanitize'

import type { MailEnvelope } from './mail-sanitize'

export function boundedCatalogMailResult(done: {
  connection: { toolkit: string }
  action: { slug: string }
  result: MailEnvelope
}) {
  const source = {
    channel: 'catalog' as const,
    toolkit: done.connection.toolkit,
    action: done.action.slug,
  }

  return boundedResult(sanitizeMailResult(source, done.result))
}
