import { FileX } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { formatSize } from '../files/contract'
import { VideoAttachmentDetails } from '../video-attachments/details'

import { AttachmentRangeRow } from './AttachmentRangeRow'
import { consentCopy, destinationCopy, inspectIssueText, totalIssueText } from './copy.ts'
import { rangeIssue, sentBytes, totalIssue } from './selection.ts'

import type { Offer } from './consent-flow.ts'
import type { Picked } from './selection.ts'

/** Who receives the PDF and whose account pays, for the selected Claude or Google connection. */
function DestinationSummary({ provider, model }: { provider: string; model: string }) {
  const rows = [
    [t('Provider'), provider],
    [t('Model'), model],
    [t('Billed to'), t('The account on your {provider} connection', { provider })],
  ] as const

  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-[10px] bg-surface-sunken px-3 py-2 text-[12px]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-tertiary">{label}</dt>
          <dd className="min-w-0 truncate text-main">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function AttachmentConsentDialog({
  offer,
  provider,
  model,
  onCancel,
  onWithoutReading,
  onConfirm,
}: {
  offer: Offer
  provider: string
  model: string
  onCancel: () => void
  onWithoutReading?: () => void
  onConfirm: (picked: Picked[]) => Promise<void>
}) {
  const copy = consentCopy()
  const { limits, skipped, destination, video } = offer
  const selected = destination && destinationCopy(destination)
  const shownProvider = video?.provider ?? selected?.provider ?? provider
  const [picked, setPicked] = useState(offer.picked)
  const [busy, setBusy] = useState(false)
  const total = totalIssue(picked, limits)
  const blocked =
    total !== null ||
    skipped.length > 0 ||
    picked.some((item) => item.range.kind !== 'video' && rangeIssue(item.range, limits) !== null)
  const used = picked.reduce((sum, item) => sum + sentBytes(item), 0)
  const size = (bytes: number) => formatSize(bytes, locale)

  async function confirm() {
    setBusy(true)
    try {
      await onConfirm(picked)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onCancel}
      title={video ? t('Review video attachment') : copy.title(shownProvider)}
      description={video ? undefined : copy.description(shownProvider, model)}
      width={520}
      footer={
        <ModalFooter
          status={
            total ? (
              <span role="alert" className="text-status-danger">
                {totalIssueText(total, { count: limits.count, size: size(limits.bytes) })}
              </span>
            ) : skipped.length > 0 ? (
              <span role="alert" className="text-status-danger">
                {video ? t('Remove the files that cannot be read.') : copy.unreadable}
              </span>
            ) : video ? undefined : (
              <span className="tabular-nums">{copy.used(size(used), size(limits.bytes))}</span>
            )
          }
        >
          <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            {copy.cancel}
          </Button>
          {onWithoutReading && !video && (
            <Button
              size="sm"
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={onWithoutReading}
            >
              {copy.withoutReading}
            </Button>
          )}
          <Button size="sm" type="button" disabled={busy || blocked} onClick={() => void confirm()}>
            {busy ? copy.preparing : video ? t('Send message') : copy.send}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        {video ? (
          video.provider &&
          video.review &&
          video.review.mode !== 'omitted' && (
            <DestinationSummary provider={video.provider} model={model} />
          )
        ) : destination && selected ? (
          <>
            <DestinationSummary provider={selected.provider} model={model} />
            <p className="text-[12px] text-secondary">
              {selected.coverage} {selected.citations}
            </p>
          </>
        ) : (
          <p className="text-[12px] text-secondary">{copy.coverage}</p>
        )}
        <ul className="divide-y divide-line-control">
          {picked.map((item, index) =>
            item.range.kind === 'video' ? (
              video?.review && (
                <li key={item.path}>
                  <VideoAttachmentDetails
                    name={item.file.name}
                    size={item.file.size}
                    review={video.review}
                  />
                </li>
              )
            ) : (
              <AttachmentRangeRow
                key={item.path}
                item={item}
                limits={limits}
                onChange={(next) =>
                  setPicked((list) => list.map((old, i) => (i === index ? next : old)))
                }
              />
            ),
          )}
          {skipped.map((item) => (
            <li key={item.path} className="flex min-w-0 items-start gap-2 py-3">
              <FileX aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-tertiary" />
              <div className="min-w-0">
                <p className="truncate text-[13px] text-main">{item.name}</p>
                <p className="text-[12px] text-tertiary">
                  {video && item.issue === 'limit'
                    ? t('Choose a video of up to 16 MB and 60 seconds.')
                    : video
                      ? t('An attachment cannot be read. Remove it and try again.')
                      : inspectIssueText(item.issue)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </ModalBody>
    </Modal>
  )
}
