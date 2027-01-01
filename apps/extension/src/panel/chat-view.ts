// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { formatFileSize } from './attachments'
import { startBlocks, withDetectedCode } from '../mexerica/detected-code'

import { renderSafeMarkdown } from './markdown'
import { createBotAvatarElement } from '../shared/bot-avatars'
import { t } from '../shared/i18n'
import { ICONS } from '../shared/icons'

import type {
  ChatMessage,
  ConversationSummary,
  DownloadTransferGroup,
  TransferUploadPart,
} from '../api/mexerica-client'

export type ToolBadge = {
  id: string
  name: string
  status: 'running' | 'done' | 'error'
  errorText?: string
}

/** The card in front and since when: a double click on the one before must not approve this one. */
let cardInFront = { callId: '', since: 0 }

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

function plainParagraph(text: string): HTMLElement {
  const p = document.createElement('p')

  p.textContent = text

  return p
}

export function renderMessagesList(args: {
  container: HTMLElement
  messages: ChatMessage[]
  streamingText: string
  statusNotice?: string
  /** A question of the app itself, under the messages. */
  question?: HTMLElement
  tools: ToolBadge[]
  approvals: ApprovalCardData[]
  handoffs: { callId: string; message: string }[]
  onApprove?: (card: ApprovalCardData, approved: boolean) => void
  onHandoffContinue?: (callId: string) => void
  downloadGroups?: DownloadTransferGroup[]
  onDownloadFile?: (groupId: string, fileId: string | undefined, fileName: string) => Promise<void>
  activeEntity?: {
    sessionId: string
    name: string
    avatar?: string
    avatarBackground?: string
    berga?: boolean
  }
  bergaSessionId?: string
  bots?: ConversationSummary[]
  onSelectBot?: (sessionId: string) => void
  onQuickUsePage?: () => void
  onQuickAnnotate?: () => void
}): void {
  const { container } = args

  container.replaceChildren()
  startBlocks()

  if (args.messages.length === 0 && !args.streamingText && !args.statusNotice) {
    const empty = document.createElement('div')

    empty.className = 'empty-state'
    if (args.activeEntity) {
      const heroAvatar = createBotAvatarElement({
        sessionId: args.activeEntity.sessionId,
        avatar: args.activeEntity.avatar,
        avatarBackground: args.activeEntity.avatarBackground,
        berga: args.activeEntity.berga,
        size: 60,
        className: 'empty-hero-avatar',
      })

      empty.appendChild(heroAvatar)
    } else {
      const mascot = document.createElement('img')

      mascot.src = 'brand/mascote.png'
      mascot.alt = ''
      mascot.className = 'empty-mascot'
      empty.appendChild(mascot)
    }
    const h = document.createElement('h3')

    h.textContent = args.activeEntity
      ? t('talkingToBot', { name: args.activeEntity.name })
      : t('emptyChatTitle')
    const p = document.createElement('p')

    p.textContent = args.activeEntity?.berga ? t('bergaDesc') : t('emptyChatBody')
    const actions = document.createElement('div')

    actions.className = 'empty-actions'
    if (args.onQuickUsePage) {
      const pageBtn = document.createElement('button')

      pageBtn.type = 'button'
      pageBtn.className = 'empty-action-btn'
      const ic = document.createElement('span')

      ic.className = 'mx-icon'
      ic.innerHTML = ICONS.globe
      const tx = document.createElement('span')

      tx.textContent = t('usePage')
      pageBtn.append(ic, tx)
      pageBtn.addEventListener('click', () => args.onQuickUsePage?.())
      actions.appendChild(pageBtn)
    }
    if (args.onQuickAnnotate) {
      const annBtn = document.createElement('button')

      annBtn.type = 'button'
      annBtn.className = 'empty-action-btn'
      const ic = document.createElement('span')

      ic.className = 'mx-icon'
      ic.innerHTML = ICONS.crosshair
      const tx = document.createElement('span')

      tx.textContent = t('annotate')
      annBtn.append(ic, tx)
      annBtn.addEventListener('click', () => args.onQuickAnnotate?.())
      actions.appendChild(annBtn)
    }
    empty.append(h, p, actions)

    const quickTargets: {
      sessionId: string
      name: string
      avatar?: string
      avatarBackground?: string
      berga?: boolean
    }[] = []

    if (args.bergaSessionId && args.activeEntity?.sessionId !== args.bergaSessionId) {
      quickTargets.push({
        sessionId: args.bergaSessionId,
        name: t('bergaName'),
        berga: true,
      })
    }
    for (const bot of args.bots ?? []) {
      if (bot.sessionId === args.activeEntity?.sessionId) continue
      quickTargets.push({
        sessionId: bot.sessionId,
        name: bot.title || bot.sessionId.slice(0, 8),
        avatar: bot.avatar,
        avatarBackground: bot.avatarBackground,
      })
    }

    if (quickTargets.length > 0 && args.onSelectBot) {
      const botsWrap = document.createElement('div')

      botsWrap.className = 'empty-bots'
      const lbl = document.createElement('span')

      lbl.className = 'empty-bots-label'
      lbl.textContent = t('chooseBotHint')
      const chips = document.createElement('div')

      chips.className = 'empty-bots-chips'
      for (const target of quickTargets.slice(0, 6)) {
        const bBtn = document.createElement('button')

        bBtn.type = 'button'
        bBtn.className = 'empty-bot-chip'
        const av = createBotAvatarElement({
          sessionId: target.sessionId,
          avatar: target.avatar,
          avatarBackground: target.avatarBackground,
          berga: target.berga,
          size: 20,
        })
        const nameSpan = document.createElement('span')

        nameSpan.textContent = target.name
        bBtn.append(av, nameSpan)
        bBtn.addEventListener('click', () => args.onSelectBot?.(target.sessionId))
        chips.appendChild(bBtn)
      }
      botsWrap.append(lbl, chips)
      empty.appendChild(botsWrap)
    }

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
            bubble.appendChild(
              withDetectedCode(display.visible, (words) => renderSafeMarkdown(words)),
            )
          } else {
            bubble.appendChild(withDetectedCode(display.visible, plainParagraph))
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
              const ic = document.createElement('span')

              ic.className = 'mx-icon'
              ic.innerHTML = ICONS.paperclip
              const nameSpan = document.createElement('span')

              nameSpan.textContent = file.fileName
              chip.append(ic, nameSpan)
              if (msg.role === 'assistant' && transfer.groupId && args.onDownloadFile) {
                const dlBtn = document.createElement('button')

                dlBtn.type = 'button'
                dlBtn.className = 'msg-dl-inline'
                dlBtn.textContent = t('downloadFile')
                dlBtn.addEventListener('click', () => {
                  dlBtn.disabled = true
                  void args
                    .onDownloadFile?.(transfer.groupId, file.id, file.fileName)
                    .finally(() => {
                      dlBtn.disabled = false
                    })
                })
                chip.appendChild(dlBtn)
              }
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
  if (args.question) container.appendChild(args.question)

  if (args.streamingText) {
    const row = document.createElement('div')

    row.className = 'msg msg--assistant'
    const bubble = document.createElement('div')

    bubble.className = 'msg-bubble msg-bubble--streaming'
    bubble.appendChild(
      withDetectedCode(args.streamingText, (words) => renderSafeMarkdown(words), true),
    )
    row.appendChild(bubble)
    container.appendChild(row)
  }

  const frontApproval = args.approvals[0]

  if (frontApproval) {
    if (cardInFront.callId !== frontApproval.callId)
      cardInFront = { callId: frontApproval.callId, since: performance.now() }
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
    no.className = 'mx-btn mx-btn-ghost mx-btn-sm'
    no.textContent = t('decline')
    no.disabled = Boolean(frontApproval.busy)
    no.addEventListener('click', () => args.onApprove?.(frontApproval, false))
    const yes = document.createElement('button')

    yes.type = 'button'
    yes.className = 'mx-btn mx-btn-primary mx-btn-sm'
    yes.textContent = t('approve')
    yes.disabled = Boolean(frontApproval.busy)
    yes.addEventListener('click', () => {
      if (performance.now() - cardInFront.since >= 500) args.onApprove?.(frontApproval, true)
    })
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
    cont.className = 'mx-btn mx-btn-primary mx-btn-sm'
    cont.textContent = t('handoffContinue')
    cont.addEventListener('click', () => args.onHandoffContinue?.(frontHandoff.callId))
    btns.appendChild(cont)
    box.append(h, d, btns)
    container.appendChild(box)
  }

  if (args.downloadGroups && args.downloadGroups.length > 0 && args.onDownloadFile) {
    const readyFiles: {
      groupId: string
      fileId?: string
      fileName: string
      size: number | null
    }[] = []

    for (const grp of args.downloadGroups) {
      for (const f of grp.files) {
        if (f.status === 'ready') {
          readyFiles.push({
            groupId: grp.groupId,
            fileId: f.id,
            fileName: f.fileName,
            size: f.size,
          })
        }
      }
    }

    if (readyFiles.length > 0) {
      const dlBox = document.createElement('div')

      dlBox.className = 'downloads-card'
      const dlHead = document.createElement('div')

      dlHead.className = 'downloads-card-head'
      dlHead.textContent = t('downloadsTitle')
      dlBox.appendChild(dlHead)

      const dlList = document.createElement('div')

      dlList.className = 'downloads-list'
      for (const item of readyFiles.slice(0, 8)) {
        const row = document.createElement('div')

        row.className = 'download-item'
        const ic = document.createElement('span')

        ic.className = 'mx-icon download-item-icon'
        ic.innerHTML = ICONS.file
        const meta = document.createElement('div')

        meta.className = 'download-item-meta'
        const nm = document.createElement('span')

        nm.className = 'download-item-name'
        nm.textContent = item.fileName
        nm.title = item.fileName
        meta.appendChild(nm)
        const sz = formatFileSize(item.size)

        if (sz) {
          const szEl = document.createElement('span')

          szEl.className = 'download-item-size'
          szEl.textContent = sz
          meta.appendChild(szEl)
        }
        const btn = document.createElement('button')

        btn.type = 'button'
        btn.className = 'download-item-btn'
        const btnIc = document.createElement('span')

        btnIc.className = 'mx-icon'
        btnIc.innerHTML = ICONS.download
        const btnTx = document.createElement('span')

        btnTx.textContent = t('downloadFile')
        btn.append(btnIc, btnTx)
        btn.addEventListener('click', () => {
          btn.disabled = true
          btnTx.textContent = t('downloadingFile')
          void args.onDownloadFile?.(item.groupId, item.fileId, item.fileName).finally(() => {
            btn.disabled = false
            btnTx.textContent = t('downloadFile')
          })
        })
        row.append(ic, meta, btn)
        dlList.appendChild(row)
      }
      dlBox.appendChild(dlList)
      container.appendChild(dlBox)
    }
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
    // Without an address it only says that the files came from a page.
    hadPage: /^URL: /m.test(match[0]),
    pageTitle: titleMatch?.[1]?.trim(),
  }
}
