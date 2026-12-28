import { Refused } from './refused'

import type { BridgeClient } from './bridge-client'
import type { Draft } from './draft-store'

export type DraftHost = (
  botId: string,
) => Promise<Pick<BridgeClient, 'features' | 'request'> | null>

export async function localDraft(
  connect: DraftHost,
  row: Draft,
  action: 'read' | 'write' | 'delete',
  text?: string,
) {
  const client = await connect(row.botId)

  if (!client) throw new Refused('The computer keeping this draft is unavailable.')
  if (!client.features.has('inbox.draft')) return undefined
  const result = (await client.request(
    'inbox.draft',
    {
      account: row.botId,
      ...row.host,
      id: row._id.toHexString(),
      expiresAt: row.expiresAt.getTime(),
      action,
      text,
    },
    10_000,
  )) as { ok?: boolean; text?: unknown } | null

  if (result?.ok !== true) throw new Refused('The draft is unavailable.')
  if (action !== 'read') return true

  return typeof result.text === 'string' && result.text.length <= 4096 ? result.text : undefined
}
