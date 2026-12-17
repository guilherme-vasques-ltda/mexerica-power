// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ChatMessage, TransferUploadPart } from '../api/mexerica-client'
import type { ApprovalCardData, ToolBadge } from './chat-view'

export type StreamTerminalState = 'none' | 'complete' | 'paused' | 'stream-done'

export type StreamTurnState = {
  text: string
  tools: ToolBadge[]
  toolDetails: Record<string, { name: string; summary: string }>
  serverApprovals: ApprovalCardData[]
  errorText: string | null
  terminal: StreamTerminalState
  pauseReason?: string
  receivedFrames: number
}

export function createStreamTurnState(): StreamTurnState {
  return {
    text: '',
    tools: [],
    toolDetails: {},
    serverApprovals: [],
    errorText: null,
    terminal: 'none',
    receivedFrames: 0,
  }
}

export function stripOpenAbApprovalPrefix(approvalId: string): string {
  return approvalId.replace(/^openab:/, '')
}

function summarizeToolInput(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  try {
    const raw = JSON.stringify(input)

    return raw.length > 180 ? `${raw.slice(0, 177)}…` : raw
  } catch {
    return ''
  }
}

function formatApprovalOptions(options: unknown): string {
  if (!Array.isArray(options) || options.length === 0) return ''
  const labels = options
    .map((o) => (o && typeof o === 'object' ? (o as { name?: unknown }).name : undefined))
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)

  return labels.length > 0 ? labels.join(' / ') : ''
}

/**
 * Pure reducer for real Mexerica backend `/agent/chat` SSE frames.
 * Handles `text-start`, `text-delta` (`delta`), `tool-input-available`,
 * `tool-output-available`, `tool-output-error`, `tool-approval-request`,
 * `error` (`errorText`), `atlas-turn-complete`, `atlas-turn-paused`, and `atlas-stream-done`.
 */
export function applyChatSseFrame(
  state: StreamTurnState,
  frame: Record<string, unknown>,
  defaultApprovalTitle: string,
): StreamTurnState {
  const type = frame.type
  const next: StreamTurnState = {
    ...state,
    receivedFrames: state.receivedFrames + 1,
  }

  if (type === 'text-start') {
    if (next.text.length > 0 && !next.text.endsWith('\n\n')) {
      next.text = `${next.text.replace(/\n+$/, '')}\n\n`
    }

    return next
  }

  if (type === 'text-delta') {
    const chunk =
      typeof frame.delta === 'string'
        ? frame.delta
        : typeof frame.text === 'string'
          ? frame.text
          : ''

    if (chunk) next.text += chunk

    return next
  }

  if (type === 'tool-input-available' && typeof frame.toolCallId === 'string') {
    const toolCallId = frame.toolCallId
    const name = typeof frame.toolName === 'string' ? frame.toolName : 'tool'
    const summary = summarizeToolInput(frame.input)

    next.toolDetails = { ...next.toolDetails, [toolCallId]: { name, summary } }
    next.tools = [
      ...next.tools.filter((x) => x.id !== toolCallId),
      { id: toolCallId, name, status: 'running' },
    ]

    return next
  }

  if (type === 'tool-output-available' && typeof frame.toolCallId === 'string') {
    const toolCallId = frame.toolCallId

    next.tools = next.tools.map((x) =>
      x.id === toolCallId ? { ...x, status: 'done' as const } : x,
    )
    next.serverApprovals = next.serverApprovals.filter((a) => a.callId !== toolCallId)

    return next
  }

  if (type === 'tool-output-error' && typeof frame.toolCallId === 'string') {
    const toolCallId = frame.toolCallId
    const errText =
      typeof frame.errorText === 'string'
        ? frame.errorText
        : typeof frame.error === 'string'
          ? frame.error
          : 'Tool execution failed'

    next.tools = next.tools.map((x) =>
      x.id === toolCallId ? { ...x, status: 'error' as const, errorText: errText } : x,
    )
    next.serverApprovals = next.serverApprovals.filter((a) => a.callId !== toolCallId)

    return next
  }

  if (type === 'tool-approval-request' && typeof frame.toolCallId === 'string') {
    const toolCallId = frame.toolCallId
    const rawApprovalId =
      typeof frame.approvalId === 'string' && frame.approvalId.length > 0
        ? frame.approvalId
        : toolCallId
    const waitId = stripOpenAbApprovalPrefix(rawApprovalId)
    const info = next.toolDetails[toolCallId]
    const optionsText = formatApprovalOptions(frame.options)
    const title = info?.name ? `${defaultApprovalTitle} (${info.name})` : defaultApprovalTitle
    const detailParts = [info?.summary, optionsText].filter(Boolean)
    const card: ApprovalCardData = {
      callId: toolCallId,
      kind: 'server',
      title,
      detail: detailParts.join(' · ') || toolCallId,
      waitId,
    }

    next.serverApprovals = [
      ...next.serverApprovals.filter((a) => !(a.kind === 'server' && a.callId === toolCallId)),
      card,
    ]

    return next
  }

  if (type === 'error') {
    const msg =
      typeof frame.errorText === 'string' && frame.errorText.trim()
        ? frame.errorText
        : typeof frame.message === 'string' && frame.message.trim()
          ? frame.message
          : 'Stream error'

    next.errorText = msg
    next.tools = next.tools.map((x) =>
      x.status === 'running' ? { ...x, status: 'error' as const, errorText: msg } : x,
    )

    return next
  }

  if (type === 'atlas-turn-complete') {
    next.terminal = 'complete'

    return next
  }

  if (type === 'atlas-turn-paused') {
    next.terminal = 'paused'
    if (typeof frame.reason === 'string') next.pauseReason = frame.reason

    return next
  }

  if (type === 'atlas-stream-done') {
    if (next.terminal === 'none') next.terminal = 'stream-done'

    return next
  }

  return next
}

/**
 * Converts a local UI message into the wire format expected by `/agent/chat`:
 * ready `transfer-upload` parts are serialized as `data-attachment` envelopes
 * without local-only `previewUrl` thumbnails, matching Desktop's `toUiMessages`.
 */
export function toChatWireMessage(msg: ChatMessage): {
  id: string
  role: 'user' | 'assistant'
  parts: unknown[]
} {
  const parts = msg.parts.flatMap<unknown>((part) => {
    if (part.type === 'transfer-upload') {
      const upload = part as TransferUploadPart

      if (upload.status !== 'ready' || !upload.groupId) return []

      return [
        {
          type: 'data-attachment',
          data: {
            type: 'transfer-upload',
            groupId: upload.groupId,
            status: 'ready',
            ...(upload.archive ? { archive: true } : {}),
            files: upload.files.map((f) => ({
              fileName: f.fileName,
              size: f.size,
              status: f.status,
            })),
          },
        },
      ]
    }
    if (part.type === 'text' && typeof part.text === 'string') {
      return [{ type: 'text', text: part.text }]
    }

    return [part]
  })

  return { id: msg.id, role: msg.role, parts }
}
