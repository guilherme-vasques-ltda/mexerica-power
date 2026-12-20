import { requireMainProcessConsent } from '../consent.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'
import { attachmentError } from '../main/mexerica/engine/responses-attachment-bytes.ts'
import { onPageGone } from '../page-owner.ts'

import { engineWindow } from './app-window.ts'

import type { Selection } from '../main/mexerica/engine/responses-attachments.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

const pages = new WeakMap<WebContents, AbortSignal>()

export function attachmentPage(event: IpcMainInvokeEvent) {
  const { sender } = event

  if (!engineWindow(event)) throw attachmentError('unavailable')
  const previous = pages.get(sender)

  if (previous) return previous
  const page = new AbortController()

  pages.set(sender, page.signal)
  onPageGone(sender, () => {
    pages.delete(sender)
    page.abort()
  })

  return page.signal
}

export function confirmAttachmentInspection(
  sender: WebContents,
  names: readonly string[],
  signal: AbortSignal,
) {
  const title = t('Inspect selected files on this device?')

  return requireMainProcessConsent(
    sender,
    {
      title,
      message: title,
      detail: t('Mexerica checks the page count or duration. No files are sent.'),
      confirmLabel: t('Inspect files'),
      review: { filesLabel: t('Attachments'), files: names.map((name) => ({ name })) },
    },
    signal,
  )
}

function timestamp(ms: number) {
  const locale = activeLocaleCode()
  const mins = Math.floor(ms / 60_000)
  const minute = new Intl.NumberFormat(locale, { useGrouping: false }).format(mins)
  const second = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: 2,
    maximumFractionDigits: 3,
  }).format((ms % 60_000) / 1000)

  return `${minute}:${second}`
}

export function confirmAttachmentSend(
  sender: WebContents,
  prompt: string,
  files: readonly { name: string; range: Selection['range'] }[],
  signal: AbortSignal,
) {
  const title = t('Send attachments to {provider}?', { provider: 'OpenAI' })

  return requireMainProcessConsent(
    sender,
    {
      title,
      message: title,
      detail: t(
        'Review the exact message and files before sending. OpenAI may charge for processing.',
      ),
      confirmLabel: t('Send attachments'),
      review: {
        filesLabel: t('Attachments'),
        files: files.map(({ name, range }) => ({
          name,
          detail:
            range.kind === 'pdf'
              ? t('The whole file goes. Pages: {count}.', {
                  count: new Intl.NumberFormat(activeLocaleCode()).format(range.pageCount),
                })
              : t('From {start} to {end} of {length}', {
                  start: timestamp(range.startMs),
                  end: timestamp(range.endMs),
                  length: timestamp(range.durationMs),
                }),
        })),
        prompt: { label: t('Message'), text: prompt },
      },
    },
    signal,
  )
}
