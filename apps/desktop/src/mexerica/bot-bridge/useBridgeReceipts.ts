// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueries } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { bridgeRequestId, readReceipts } from './receiptState'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'
import type { AgentPersistedMessage } from '../../api/agent-types'

export type BridgeReceiptSource = { links: BridgeLink[]; requestReceipts: boolean }

const BATCH_SIZE = 100

function receiptQueries(team: string, user: string, channel: string, ids: string[]) {
  return Array.from({ length: Math.ceil(ids.length / BATCH_SIZE) }, (_, index) => {
    const requestIds = ids.slice(BATCH_SIZE * index, BATCH_SIZE * (index + 1))

    return {
      queryKey: queryKeys.bridgeReceipts(team, user, channel, requestIds),
      queryFn: async () => {
        const result = await bridgeCall<{ receipts?: unknown }>(team, {
          kind: 'receipts',
          channel,
          requestIds,
        })

        return readReceipts(result?.receipts).filter(({ requestId }) =>
          requestIds.includes(requestId),
        )
      },
    }
  })
}

/** Visible requests missing from the live queue can still have an outcome in history. */
export function useBridgeReceipts(
  team: string,
  user: string,
  channel: string,
  messages: Pick<AgentPersistedMessage, 'id'>[],
  source?: BridgeReceiptSource,
) {
  const live = new Map<string, BridgeReceipt>()

  for (const link of source?.links ?? []) {
    const grant = link.conversations.find((item) => item.channel === channel)

    for (const receipt of readReceipts(grant?.receipts)) live.set(receipt.requestId, receipt)
  }
  const missing = source?.requestReceipts
    ? messages.flatMap((message) => {
        const id = bridgeRequestId(message.id)

        return id && !live.has(id) ? [id] : []
      })
    : []
  const reads = useQueries({ queries: receiptQueries(team, user, channel, missing) }, queryClient)
  const failed = reads.filter((read) => read.isError)
  const receipts = new Map<string, BridgeReceipt>()

  for (const read of reads) {
    for (const receipt of read.data ?? []) receipts.set(receipt.requestId, receipt)
  }
  for (const [id, receipt] of live) receipts.set(id, receipt)

  return {
    receipts,
    loading: reads.some((read) => read.isPending),
    failed: failed.length > 0,
    retry: () => failed.forEach((read) => void read.refetch()),
  }
}
