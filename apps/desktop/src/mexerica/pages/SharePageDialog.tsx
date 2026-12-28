import { clsx } from 'clsx'
import { Check, Copy, ExternalLink, Link2, Lock } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { showPage } from './openPage'
import { ReviewNotice } from './ReviewNotice'

import type { OnlinePage, PageVisibility } from '../../../shared/mexerica/pages'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

const choices = () =>
  [
    {
      value: 'private',
      Icon: Lock,
      label: t('Only you'),
      hint: t('Opens from Mexerica, with your account.'),
    },
    {
      value: 'link',
      Icon: Link2,
      label: t('Anyone with the link'),
      hint: t('Opens without signing in. The link can be passed on.'),
    },
  ] as const

/** Who opens a published page, its address, and a way to see it as it is online. */
export function SharePageDialog({
  page,
  open,
  onClose,
  onChanged,
  onOpen,
}: {
  page: OnlinePage
  open: boolean
  onClose: () => void
  onChanged: () => Promise<unknown>
  onOpen: OpenLink | undefined
}) {
  const [saving, setSaving] = useState<PageVisibility | null>(null)
  const chosen = saving ?? page.visibility
  const waiting = page.visibility === 'private' && page.review?.status === 'pending'

  const choose = async (visibility: PageVisibility) => {
    setSaving(visibility)
    try {
      const { id, version } = page

      await window.api.mexericaPages({ kind: 'visibility', id, version, visibility })
    } catch (error) {
      toast.apiError(t('Could not change who can open the page'), error, {
        fallback: t('Try again.'),
      })
    } finally {
      await onChanged()
      setSaving(null)
    }
  }
  const show = async () => {
    if (await showPage(page, onOpen)) onClose()
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(page.url)
      toast.success(t('Link copied'))
    } catch {
      toast.error(t('Could not copy the link'))
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('Share')}
      description={page.title}
      width={440}
      footer={
        <ModalFooter>
          <Button variant="secondary" size="sm" onClick={() => void show()}>
            <ExternalLink aria-hidden className="size-3.5" strokeWidth={1.75} />
            {t('Open')}
          </Button>
          {(!page.reviewsPublicChanges || page.visibility === 'link') && (
            <Button size="sm" onClick={() => void copy()}>
              <Copy aria-hidden className="size-3.5" strokeWidth={1.75} />
              {t('Copy link')}
            </Button>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="pt-3">
        <p dir="ltr" className="m-0 mb-3 select-text break-all text-[12.5px] text-secondary">
          {page.url}
        </p>
        <ReviewNotice review={page.review} />
        <div role="radiogroup" aria-label={t('Who can open it')} className="flex flex-col gap-1">
          {choices().map(({ value, Icon, label, hint }) => (
            <label
              key={value}
              className={clsx(
                'flex cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-line-focus motion-reduce:transition-none',
                chosen === value ? 'bg-state-selected' : 'hover:bg-state-hover',
              )}
            >
              <input
                type="radio"
                name="page-visibility"
                className="sr-only"
                checked={chosen === value}
                disabled={saving !== null}
                onChange={() => void choose(value)}
              />
              <Icon aria-hidden className="size-4 shrink-0 text-secondary" strokeWidth={1.75} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[13px] font-medium text-main">{label}</span>
                <span className="text-[12px] leading-5 text-secondary">
                  {value === 'link' && page.reviewsPublicChanges
                    ? t('Public changes are reviewed before they go live.')
                    : hint}
                </span>
              </span>
              {chosen === value && (
                <Check aria-hidden className="size-4 shrink-0 text-main" strokeWidth={1.75} />
              )}
            </label>
          ))}
        </div>
        {waiting && (
          <Button
            variant="secondary"
            size="sm"
            disabled={saving !== null}
            onClick={() => void choose('private')}
          >
            {t('Cancel request')}
          </Button>
        )}
      </ModalBody>
    </Modal>
  )
}
