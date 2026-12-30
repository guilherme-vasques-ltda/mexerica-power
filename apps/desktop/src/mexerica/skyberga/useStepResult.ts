// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { isStepResult, RESULT_LEASE_MS } from '../../../shared/mexerica/skyberga-result.ts'

import { desktopBridge } from './desktop-bridge.ts'

import type { StepResult } from '../../../shared/mexerica/skyberga-result.ts'
import type { Tab } from '../../components/agent/panel/model'
import type { DesktopBridge } from './desktop-bridge.ts'

export function useStepResult(
  tab: Pick<Tab, 'readOnly' | 'foreign' | 'messages' | 'sessionId'>,
  teamId?: string,
) {
  const conversationId = teamId && !tab.readOnly && !tab.foreign ? tab.sessionId : undefined
  const result = useResultLease(conversationId, teamId)

  if (!result) return null
  const matches = tab.messages.filter(({ id }) => id === result.messageId)

  return matches.length === 1 && matches[0]?.role === 'user' ? result : null
}

export function useResultLease(conversationId?: string, teamId?: string) {
  const [result, setResult] = useState<StepResult | null>(null)

  useEffect(() => {
    if (!conversationId) return
    const host: Partial<DesktopBridge['host']> | undefined = desktopBridge()?.host

    if (!host?.onStepResult) return
    let timer: ReturnType<typeof setTimeout>
    const clear = () => setResult(null)
    const off = host.onStepResult((value) => {
      clearTimeout(timer)
      if (
        !isStepResult(value) ||
        value?.conversationId !== conversationId ||
        (teamId !== undefined && value.teamId !== teamId)
      )
        return clear()
      const remaining = value.validUntil - Date.now()

      if (remaining <= 0 || remaining > RESULT_LEASE_MS) return clear()
      setResult(value)
      timer = setTimeout(clear, remaining)
    })

    return () => {
      off()
      clearTimeout(timer)
      clear()
    }
  }, [conversationId, teamId])

  return result &&
    result.conversationId === conversationId &&
    (teamId === undefined || result.teamId === teamId)
    ? result
    : null
}

export function useHudResult(conversationId?: string) {
  const result = useResultLease(conversationId)
  const [dismissed, setDismissed] = useState({ messageId: '', receipts: new Set<string>() })
  const notice = result && result.messageId !== dismissed.messageId ? result : null

  return {
    notice,
    dismiss:
      notice && notice.status !== 'running'
        ? () => {
            setDismissed(({ receipts }) => ({
              messageId: notice.messageId,
              receipts: notice.receiptId ? new Set([...receipts, notice.receiptId]) : receipts,
            }))
          }
        : undefined,
    hides: (id?: string, shown?: boolean) =>
      id !== undefined &&
      (dismissed.receipts.has(id) ||
        (shown === true && notice?.status === 'finished' && notice.receiptId === id)),
  }
}
