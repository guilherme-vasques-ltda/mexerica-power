// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Copy, Eye, List } from 'lucide-react'
import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { VisualizePromptContext } from '../../components/agent/visualize/visualizePromptContext'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { matchRequest, ownRequests } from './requests'

import type { Message } from '../../components/agent/panel/model'

export function MyRequests({
  messages,
  userId,
  foreign,
  hasEarlier,
  jumpTo,
}: {
  messages: Message[]
  userId?: string
  foreign?: boolean
  hasEarlier?: boolean
  jumpTo: (id: string) => void
}) {
  const rows = useMemo(() => ownRequests(messages, userId, foreign), [messages, userId, foreign])
  const draft = useContext(VisualizePromptContext)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [previewId, setPreviewId] = useState<string>()
  const preview = rows.find((row) => row.id === previewId && row.text.trim())
  const showingPreview = Boolean(preview)
  const scroller = useRef<HTMLOListElement>(null)
  const returned = useRef({ scroll: 0, id: '', preview: false })
  const attachment = t('Attachment')
  const results = rows.filter((row) => matchRequest(row, filter, attachment))

  useLayoutEffect(() => {
    if (!open || showingPreview || !scroller.current) return
    const list = scroller.current
    const attr = returned.current.preview ? 'data-preview-id' : 'data-request-id'
    const previous = list.querySelector<HTMLButtonElement>(
      `[${attr}="${CSS.escape(returned.current.id)}"]`,
    )

    list.scrollTop = returned.current.scroll
    if (previous) {
      const frame = requestAnimationFrame(() => previous.focus({ preventScroll: true }))

      return () => cancelAnimationFrame(frame)
    }
  }, [open, showingPreview])

  function close() {
    setPreviewId(undefined)
    setOpen(false)
  }

  if (!rows.length) return null

  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        className="size-8"
        title={t('My requests')}
        aria-label={t('My requests')}
        onClick={() => setOpen(true)}
      >
        <List size={15} aria-hidden />
      </Button>
      <Modal
        open={open}
        title={t('My requests')}
        description={hasEarlier ? t('Some earlier messages are not loaded yet.') : undefined}
        onClose={close}
      >
        {open && preview && (
          <RequestPreview
            text={preview.text}
            onBack={() => setPreviewId(undefined)}
            onInsert={
              draft
                ? () => {
                    draft.insert(preview.text)
                    close()
                  }
                : undefined
            }
          />
        )}
        {!preview && (
          <div className="flex flex-col gap-3 p-4">
            <input
              type="search"
              className="h-9 min-w-0 rounded-lg border border-line-control bg-surface-sunken px-3 text-sm text-main focus-visible:ring-1 focus-visible:ring-line-focus"
              placeholder={t('Search requests')}
              aria-label={t('Search requests')}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value)
                returned.current = { scroll: 0, id: '', preview: false }
                if (scroller.current) scroller.current.scrollTop = 0
              }}
            />
            <ol ref={scroller} className="max-h-[46vh] overflow-y-auto">
              {results.map(({ id, text, number }) => (
                <li key={id} className="flex items-start gap-1">
                  <Button
                    variant="ghost"
                    data-request-id={id}
                    className="min-h-9 min-w-0 flex-1 justify-start gap-2 !whitespace-normal text-start"
                    onClick={() => {
                      returned.current = {
                        scroll: scroller.current?.scrollTop ?? 0,
                        id,
                        preview: false,
                      }
                      close()
                      jumpTo(id)
                    }}
                  >
                    <span className="shrink-0 text-tertiary">{number}.</span>
                    <span dir="auto" className="line-clamp-2 min-w-0 break-words">
                      {text.trim() || attachment}
                    </span>
                  </Button>
                  {text.trim() && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        data-preview-id={id}
                        aria-label={t('Preview')}
                        title={t('Preview')}
                        onClick={() => {
                          returned.current = {
                            scroll: scroller.current?.scrollTop ?? 0,
                            id,
                            preview: true,
                          }
                          setPreviewId(id)
                        }}
                      >
                        <Eye size={14} aria-hidden />
                      </Button>
                      <CopyRequest text={text} />
                    </>
                  )}
                </li>
              ))}
            </ol>
            {results.length === 0 && (
              <p role="status" className="text-sm text-secondary">
                {t('No results')}
              </p>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}

function RequestPreview({
  text,
  onBack,
  onInsert,
}: {
  text: string
  onBack: () => void
  onInsert?: () => void
}) {
  const fullText = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => fullText.current?.focus({ preventScroll: true }), [])

  return (
    <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
      <div
        ref={fullText}
        tabIndex={0}
        role="region"
        aria-label={t('Preview')}
        dir="auto"
        className="selectable max-h-[46vh] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-line-control bg-surface-sunken p-3 text-sm text-main focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        {text}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>
          {t('Back')}
        </Button>
        {onInsert && <Button onClick={onInsert}>{t('Add to draft')}</Button>}
      </div>
    </div>
  )
}

function CopyRequest({ text }: { text: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={t('Copy')}
      title={t('Copy')}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => announce(t('Copied')),
          () => toast.error(t('Could not copy message'), t('Clipboard was blocked.')),
        )
      }
    >
      <Copy size={14} aria-hidden />
    </Button>
  )
}
