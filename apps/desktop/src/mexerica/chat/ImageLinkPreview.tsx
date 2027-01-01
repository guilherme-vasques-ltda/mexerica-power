// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { PreviewCard } from '@base-ui/react/preview-card'
import clsx from 'clsx'
import { useState } from 'react'

import { ReplyImage } from '../../components/agent/ReplyImage'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { usePrivateMediaCovered } from '../broadcast-mode/usePrivateMediaCovered'
import { currentImageTrust } from '../current-image-trust'
import { approvedImages, cardHost, loadsOnItsOwn } from '../external-image-policy'
import { OUTSIDE_IMAGES } from '../outside-images/where'

import {
  formatImageDimensions,
  imageLinkFileName,
  isImageFileUrl,
  isSvgLink,
  replyImageGroupId,
} from './imageLinkTarget'

import type { ReactNode } from 'react'

function ImagePreviewBody({
  href,
  teamId,
  open,
}: {
  href: string
  teamId?: string
  open: boolean
}) {
  const groupId = replyImageGroupId(href)
  const [dimensions, setDimensions] = useState<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [approved, setApproved] = useState(() => approvedImages.has(href))
  const covered = usePrivateMediaCovered(href)

  if (!open) return null
  if (groupId) {
    return (
      <div className="max-h-60 overflow-hidden rounded-md [&_button:has(iframe)]:h-56 [&_img]:max-h-56 [&_img]:w-auto">
        <ReplyImage groupId={groupId} teamId={teamId} alt={t('Image preview')} />
      </div>
    )
  }

  const trust = currentImageTrust()
  const trusted = loadsOnItsOwn(href, trust) || approved
  const host = trusted ? null : cardHost(href, trust.page)
  const fileName = imageLinkFileName(href)

  if (!trusted) {
    if (!host) return null

    return (
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-center rounded-md border border-line-control px-3 py-4 text-xs text-secondary transition-colors hover:bg-state-hover hover:text-main"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          approvedImages.add(href)
          setApproved(true)
        }}
      >
        {t('Click to load image from {domain}', { domain: host })}
      </button>
    )
  }

  if (failed) {
    return (
      <div className="rounded-md border border-line-control/60 px-3 py-3 text-xs text-tertiary">
        {t('Image preview unavailable')}
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      <PrivateMedia itemKey={href} className="block">
        <div className="flex max-h-56 items-center justify-center overflow-hidden rounded-md bg-surface">
          <img
            src={href}
            alt={fileName ?? t('Image preview')}
            referrerPolicy="no-referrer"
            className="max-h-56 w-auto max-w-full object-contain"
            onLoad={(event) => {
              const img = event.currentTarget

              setDimensions(formatImageDimensions(img.naturalWidth, img.naturalHeight))
            }}
            onError={() => setFailed(true)}
          />
        </div>
      </PrivateMedia>
      {(fileName ?? dimensions) && (
        <div className="flex items-center justify-between gap-2 text-xs text-tertiary">
          <span className="truncate">{covered ? '' : (fileName ?? '')}</span>
          {dimensions && <span className="shrink-0 tabular-nums">{dimensions}</span>}
        </div>
      )}
    </div>
  )
}

/** Wraps an image link in a hover/focus preview card while respecting the external image policy. */
export function ImageLinkPreview({
  href,
  teamId,
  children,
}: {
  href: string
  teamId?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)

  if (!isImageFileUrl(href) || isSvgLink(href)) return <>{children}</>
  const groupId = replyImageGroupId(href)

  if (!groupId) {
    const trust = currentImageTrust()

    if (
      !loadsOnItsOwn(href, trust) &&
      !approvedImages.has(href) &&
      // The link itself already opens the picture in its own tab.
      (OUTSIDE_IMAGES === 'new-tab' || !cardHost(href, trust.page))
    )
      return <>{children}</>
  }

  return (
    <PreviewCard.Root open={open} onOpenChange={setOpen}>
      <PreviewCard.Trigger delay={300} closeDelay={150} render={<span className="inline" />}>
        {children}
      </PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner side="top" align="start" sideOffset={6} className="z-floating">
          <PreviewCard.Popup
            className={(popup) =>
              clsx(
                't-dropdown max-w-xs rounded-lg border border-line-control/60 bg-surface-raised p-2 text-main shadow-[shadow:var(--surface-shadow)] outline-none',
                popup.open && 'is-open',
                popup.transitionStatus === 'ending' && 'is-closing',
              )
            }
          >
            <ImagePreviewBody key={href} href={href} teamId={teamId} open={open} />
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  )
}
