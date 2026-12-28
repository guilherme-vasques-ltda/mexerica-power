import { useRef, useState } from 'react'

import { api } from '../../api'
import { onlyThisPress } from '../agent/panel/onePress'

import type { ToolApprovalResult } from '../../api/agent-chat-types'

type Choice = 'allow' | 'reject'

export function useToolApproval(
  sessionId: string,
  toolCallId: string,
  teamId: string,
  waitId?: string,
) {
  const request = useRef<{ choice: Choice; id: string } | null>(null)
  const sendingRef = useRef(false)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<ToolApprovalResult>()
  const [failed, setFailed] = useState(false)

  const decide = async (choice: Choice) => {
    if (sendingRef.current || result?.ok) return
    sendingRef.current = true
    onlyThisPress()
    setSending(true)
    setFailed(false)
    if (request.current?.choice !== choice) request.current = { choice, id: crypto.randomUUID() }
    try {
      const args = [sessionId, toolCallId, teamId, choice] as const
      const reply = waitId
        ? await api.agentDecideToolApproval(...args, { waitId, resolutionId: request.current.id })
        : await api.agentDecideToolApproval(...args)

      setResult(reply)
    } catch {
      setFailed(true)
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  return { decide, sending, result, failed }
}
