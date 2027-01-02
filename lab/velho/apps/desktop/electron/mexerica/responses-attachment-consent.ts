import {
  videoConsentNotice,
  videoModeLabel,
  videoTimeLine,
} from '../../shared/mexerica/video-attachment-copy.ts'
import { requireMainProcessConsent } from '../consent.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'
import { attachmentError } from '../main/mexerica/engine/responses-attachment-bytes.ts'
import { onPageGone } from '../page-owner.ts'

import { engineWindow } from './app-window.ts'

import type { VideoReview } from '../../shared/mexerica/video-attachments.ts'
import type { OriginalPdfDestination } from '../main/mexerica/engine/original-pdf-engine.ts'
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
  files: readonly { name: string; range: Selection['range']; video?: VideoReview }[],
  signal: AbortSignal,
  destination?: OriginalPdfDestination,
  videoProvider?: { provider: 'google' | 'openai'; model: string },
) {
  const videoName = videoProvider?.provider === 'google' ? 'Google' : 'OpenAI'
  const provider = destination ? providerName(destination.provider) : videoName
  const keptOnly = files.every(({ video }) => video?.mode === 'omitted')
  const title = keptOnly
    ? t('Keep video on this device?')
    : t('Send attachments to {provider}?', { provider })
  let detail = t(
    'Review the exact message and files before sending. OpenAI may charge for processing.',
  )

  if (keptOnly) detail = videoConsentNotice('omitted', t)
  else if (videoProvider)
    detail = t(
      'They go only with this reply, through your {provider} connection ({model}). {provider} may charge your account for this use.',
      { provider, model: videoProvider.model },
    )
  else if (destination) detail = payerNotice(destination)

  return requireMainProcessConsent(
    sender,
    {
      title,
      message: title,
      detail,
      confirmLabel: keptOnly ? t('Send message') : t('Send attachments'),
      review: {
        filesLabel: t('Attachments'),
        files: files.map(({ name, range, video }) => ({
          name,
          detail: reviewLine(range, video, videoProvider ? videoName : undefined),
        })),
        prompt: { label: t('Message'), text: prompt },
      },
    },
    signal,
  )
}

function reviewLine(range: Selection['range'], video?: VideoReview, provider?: string) {
  if (range.kind === 'video')
    return video
      ? [
          videoModeLabel(video, t, activeLocaleCode()),
          videoTimeLine(video, t),
          video.mode === 'omitted' ? '' : videoConsentNotice(video.mode, t, provider),
        ]
          .filter(Boolean)
          .join(' · ')
      : t('Video not sent to the AI')
  if (range.kind === 'pdf')
    return t('The whole file goes. Pages: {count}.', {
      count: new Intl.NumberFormat(activeLocaleCode()).format(range.pageCount),
    })

  return t('From {start} to {end} of {length}', {
    start: timestamp(range.startMs),
    end: timestamp(range.endMs),
    length: timestamp(range.durationMs),
  })
}

function providerName(provider: OriginalPdfDestination['provider']) {
  return provider === 'anthropic' ? 'Anthropic' : 'Google'
}

function payerNotice(destination: OriginalPdfDestination) {
  return t(
    'They go only with this reply, through your {provider} connection ({model}). {provider} may charge your account for this use.',
    {
      provider: providerName(destination.provider),
      model: destination.model,
    },
  )
}

export function confirmOriginalPdfTest(
  sender: WebContents,
  destination: OriginalPdfDestination,
  signal: AbortSignal,
) {
  return requireMainProcessConsent(
    sender,
    {
      title: t('Test connection'),
      message: t('Send attachments to {provider}?', {
        provider: providerName(destination.provider),
      }),
      detail: t(
        'Mexerica sends a sample PDF it made to check that {provider} ({model}) reads PDFs. Your files and messages are not sent. {provider} may charge your account for this test. A test that passes is not repeated for this conversation for 30 minutes.',
        { provider: providerName(destination.provider), model: destination.model },
      ),
      confirmLabel: t('Run test'),
      review: {
        filesLabel: t('Test connection'),
        files: [{ name: t('Sample PDF made by Mexerica') }],
      },
    },
    signal,
  )
}
