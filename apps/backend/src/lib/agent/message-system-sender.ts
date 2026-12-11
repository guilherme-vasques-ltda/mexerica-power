import { BRAND_NAME } from '@/mexerica/brand'

import type { MessageMetadata } from './message-metadata'

/** Who a turn no person typed is from: a Trigger, a channel, GitHub, or the product itself.
 * The id stays the upstream sender's; only the name people read is the brand. */
export function systemSender(
  id: string,
  displayName: string,
  resourceUrl?: string,
): MessageMetadata {
  return {
    version: 1,
    sender: {
      type: 'system',
      id,
      displayName: displayName === 'Nuphos' ? BRAND_NAME : displayName,
    },
    source: 'agent.resource',
    ...(resourceUrl ? { resourceUrl } : {}),
    sentAt: new Date().toISOString(),
  }
}
