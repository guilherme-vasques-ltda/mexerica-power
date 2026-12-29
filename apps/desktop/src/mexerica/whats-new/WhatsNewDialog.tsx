import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { changelogUrl } from '../product-urls'

import type { NewsKind, NewsPage } from './news'

const LABELS: Record<NewsKind, string> = {
  new: t('New|release news'),
  improved: t('Improved|release news'),
  fixed: t('Fixed|release news'),
}

// Guarani has no dates in the browser's data; Spanish is the other language of Paraguay.
const day = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString([locale, 'es'], { day: 'numeric', month: 'long' })

/** `**bold**` marks the names of buttons and screens. */
const withBold = (text: string) =>
  text.split('**').map((part, i) =>
    i % 2 ? (
      <strong key={i} className="font-semibold text-main">
        {part}
      </strong>
    ) : (
      part
    ),
  )

/** One page per version, oldest first. */
export function WhatsNewDialog({
  open,
  news,
  startAt = 0,
  onClose,
}: {
  open: boolean
  news: NewsPage[]
  startAt?: number
  onClose: () => void
}) {
  const [index, setIndex] = useState(startAt)
  const page = news[index]
  const last = index === news.length - 1

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("What's new in Mexerica {version}", { version: news[news.length - 1].version })}
      width={560}
      headerDivider="scroll"
      focusFirstControl={false}
      scrollResetKey={page.version}
      footer={
        <ModalFooter
          status={
            <Button
              variant="ghost"
              size="sm"
              className="-ms-2.5"
              onClick={() => void api.appOpenExternal(changelogUrl(locale))}
            >
              {t('See the full notes')}
              <ArrowUpRight aria-hidden className="size-3.5 shrink-0 rtl:-scale-x-100" />
              <span className="sr-only">{t('Opens in your browser')}</span>
            </Button>
          }
        >
          {news.length > 1 && (
            <div className="flex items-center gap-1 text-[12px] tabular-nums text-secondary">
              <IconButton
                label={t('Previous page')}
                icon={<ChevronLeft className="rtl:-scale-x-100" />}
                disabled={index === 0}
                onClick={() => setIndex(index - 1)}
              />
              <span aria-live="polite">
                {t('{count} of {total}', { count: index + 1, total: news.length })}
              </span>
              <IconButton
                label={t('Next page')}
                icon={<ChevronRight className="rtl:-scale-x-100" />}
                disabled={last}
                onClick={() => setIndex(index + 1)}
              />
            </div>
          )}
          <Button size="sm" onClick={last ? onClose : () => setIndex(index + 1)}>
            {last ? t('Close') : t('Next|release news')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="min-h-[220px]">
        {/* What useRestartProbe looks for: this dialog never holds an update's restart. */}
        <article data-whats-new="">
          <h3 className="text-[14px] font-semibold text-main">
            <span className="tabular-nums">{page.version}</span> · {day(page.date)}
          </h3>
          <ul className="mt-3 list-disc space-y-2.5 ps-4 leading-5 text-secondary marker:text-tertiary">
            {page.items.map(({ kind, text }) => (
              <li key={text.en}>
                <strong className="font-semibold text-main">{LABELS[kind]}:</strong>{' '}
                {withBold(text[locale])}
              </li>
            ))}
          </ul>
        </article>
      </ModalBody>
    </Modal>
  )
}
