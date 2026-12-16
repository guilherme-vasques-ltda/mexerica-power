// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { renderSafeMarkdown } from './markdown'
import { t } from '../shared/i18n'

import type { ChatMessage, TransferUploadPart } from '../api/mexerica-client'

export type ToolBadge = {
  id: string
  name: string
  status: 'running' | 'done' | 'error'
  errorText?: string
}

export type ApprovalCardData = {
  callId: string
  kind: 'browser' | 'server'
  title: string
  detail: string
  waitId?: string
  busy?: boolean
}

const SAFE_IMAGE_DATA_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i

function isSafeImageSrc(url: string): boolean {
  if (SAFE_IMAGE_DATA_RE.test(url)) return true
  try {
    const parsed = new URL(url)

    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function renderMessagesList(args: {
  container: HTMLElement
  messages: ChatMessage[]
  streamingText: string
  statusNotice?: string
  tools: ToolBadge[]
  approvals: ApprovalCardData[]
  handoffs: { callId: string; message: string }[]
  onApprove?: (card: ApprovalCardData, approved: boolean) => void
  onHandoffContinue?: (callId: string) => void
}): void {
  const { container } = args

  container.replaceChildren()

  if (args.messages.length === 0 && !args.streamingText && !args.statusNotice) {
    const empty = document.createElement('div')

    empty.className = 'empty-state'
    const h = document.createElement('h3')

    h.textContent = t('emptyChatTitle')
    const p = document.createElement('p')

    p.textContent = t('emptyChatBody')
    empty.append(h, p)
    container.appendChild(empty)
  }

  for (const msg of args.messages) {
    const row = document.createElement('div')

    row.className = `msg msg--${msg.role}`
    const bubble = document.createElement('div')

    bubble.className = 'msg-bubble'
    for (const part of msg.parts) {
      if (part.type === 'text' && typeof part.text === 'string') {
        const display = stripInternalPageBlock(part.text)

        if (display.hadPage) {
          const pill = document.createElement('div')

          pill.className = 'msg-context-pill'
          pill.textContent = display.pageTitle || t('pageAttached')
          bubble.appendChild(pill)
        }
        if (display.visible) {
          if (msg.role === 'assistant') {
            bubble.appendChild(renderSafeMarkdown(display.visible))
          } else {
            const p = document.createElement('p')

            p.textContent = display.visible
            bubble.appendChild(p)
          }
        }
      } else if (
        part.type === 'file' &&
        typeof part.url === 'string' &&
        typeof part.mediaType === 'string' &&
        part.mediaType.startsWith('image/') &&
        isSafeImageSrc(part.url)
      ) {
        const img = document.createElement('img')

        img.className = 'msg-thumb'
        img.src = part.url
        img.alt = typeof part.filename === 'string' ? part.filename : 'attachment'
        bubble.appendChild(img)
      } else if (part.type === 'transfer-upload' || part.type === 'data-attachment') {
        const transfer = (
          part.type === 'data-attachment' ? (part as { data?: TransferUploadPart }).data : part
        ) as TransferUploadPart | undefined

        if (transfer?.files?.length) {
          for (const file of transfer.files) {
            if (file.previewUrl && isSafeImageSrc(file.previewUrl)) {
              const img = document.createElement('img')

              img.className = 'msg-thumb'
              img.src = file.previewUrl
              img.alt = file.fileName
              bubble.appendChild(img)
            } else {
              const chip = document.createElement('div')

              chip.className = 'msg-context-pill'
              chip.textContent = `📎 ${file.fileName}`
              bubble.appendChild(chip)
            }
          }
        }
      }
    }
    if (bubble.childNodes.length > 0) {
      row.appendChild(bubble)
      container.appendChild(row)
    }
  }

  if (args.tools.length > 0) {
    const tray = document.createElement('div')

    tray.className = 'tool-tray'
    for (const tool of args.tools) {
      const chip = document.createElement('span')

      chip.className = `tool-chip tool-chip--${tool.status}`
      chip.textContent = tool.status === 'error' ? `${tool.name} (!)` : tool.name
      if (tool.errorText) chip.title = tool.errorText
      tray.appendChild(chip)
    }
    container.appendChild(tray)
  }

  if (args.statusNotice) {
    const note = document.createElement('div')

    note.className = 'status-notice'
    note.textContent = args.statusNotice
    container.appendChild(note)
  }

  if (args.streamingText) {
    const row = document.createElement('div')

    row.className = 'msg msg--assistant'
    const bubble = document.createElement('div')

    bubble.className = 'msg-bubble msg-bubble--streaming'
    bubble.appendChild(renderSafeMarkdown(args.streamingText))
    row.appendChild(bubble)
    container.appendChild(row)
  }

  const frontApproval = args.approvals[0]

  if (frontApproval) {
    const box = document.createElement('div')

    box.className = 'action-card'
    const h = document.createElement('div')

    h.className = 'action-card-title'
    const queueSuffix =
      args.approvals.length > 1
        ? ` · ${t('approvalQueueCount', { n: args.approvals.length - 1 })}`
        : ''

    h.textContent = `${frontApproval.title}${queueSuffix}`
    const d = document.createElement('div')

    d.className = 'action-card-detail'
    d.textContent = frontApproval.detail
    const btns = document.createElement('div')

    btns.className = 'action-card-btns'
    const no = document.createElement('button')

    no.type = 'button'
    no.className = 'btn btn-ghost'
    no.textContent = t('decline')
    no.disabled = Boolean(frontApproval.busy)
    no.addEventListener('click', () => args.onApprove?.(frontApproval, false))
    const yes = document.createElement('button')

    yes.type = 'button'
    yes.className = 'btn btn-primary'
    yes.textContent = t('approve')
    yes.disabled = Boolean(frontApproval.busy)
    yes.addEventListener('click', () => args.onApprove?.(frontApproval, true))
    btns.append(no, yes)
    box.append(h, d, btns)
    container.appendChild(box)
  }

  const frontHandoff = args.handoffs[0]

  if (frontHandoff) {
    const box = document.createElement('div')

    box.className = 'action-card action-card--handoff'
    const h = document.createElement('div')

    h.className = 'action-card-title'
    const queueSuffix =
      args.handoffs.length > 1
        ? ` · ${t('approvalQueueCount', { n: args.handoffs.length - 1 })}`
        : ''

    h.textContent = `${t('handoffTitle')}${queueSuffix}`
    const d = document.createElement('div')

    d.className = 'action-card-detail'
    d.textContent = frontHandoff.message
    const btns = document.createElement('div')

    btns.className = 'action-card-btns'
    const cont = document.createElement('button')

    cont.type = 'button'
    cont.className = 'btn btn-primary'
    cont.textContent = t('handoffContinue')
    cont.addEventListener('click', () => args.onHandoffContinue?.(frontHandoff.callId))
    btns.appendChild(cont)
    box.append(h, d, btns)
    container.appendChild(box)
  }

  container.scrollTop = container.scrollHeight
}

function stripInternalPageBlock(text: string): {
  visible: string
  hadPage: boolean
  pageTitle?: string
} {
  const re = /<untrusted_browser_page>[\s\S]*?<\/untrusted_browser_page>/g
  const match = re.exec(text)

  if (!match) return { visible: text, hadPage: false }
  const titleMatch = /^Title:\s*(.+)$/m.exec(match[0])

  return {
    visible: text.replace(re, '').trim(),
    hadPage: true,
    pageTitle: titleMatch?.[1]?.trim(),
  }
}
