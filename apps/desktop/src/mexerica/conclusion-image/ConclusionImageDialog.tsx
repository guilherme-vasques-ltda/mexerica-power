// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { renderConclusion } from './paint'
import { CONCLUSION_LIMIT, hasPrivateDetail } from './selection'

export function ConclusionImageDialog({
  text,
  stillAllowed,
  onClose,
}: {
  text: string
  stillAllowed: () => boolean
  onClose: () => void
}) {
  const [draft, edit] = useState(text)
  const [preview, setPreview] = useState<{ text: string; url: string; blob: Blob }>()
  const [failedText, setFailedText] = useState<string>()
  const [copying, setCopying] = useState(false)
  const [retry, setRetry] = useState(0)
  const trimmed = draft.trim()
  const size = trimmed.length
  const privateDetail = hasPrivateDetail(trimmed)
  const tooLong = size > CONCLUSION_LIMIT || trimmed.split('\n').length > 24
  const canRender = size > 0 && !tooLong && !privateDetail
  const current = canRender && preview?.text === trimmed ? preview : undefined
  const failed = failedText === trimmed

  useEffect(() => {
    if (!canRender) return
    let active = true
    let url: string | undefined

    setFailedText(undefined)
    const timer = window.setTimeout(() => {
      void renderConclusion(trimmed)
        .then((blob) => {
          if (!active) return
          url = URL.createObjectURL(blob)
          setPreview({ text: trimmed, url, blob })
        })
        .catch(() => {
          if (active) setFailedText(trimmed)
        })
    }, 120)

    return () => {
      active = false
      window.clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
      setPreview(undefined)
    }
  }, [canRender, retry, trimmed])

  async function copy() {
    if (!current || copying || !stillAllowed()) return

    setCopying(true)
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': current.blob })])
      toast.success(t('Copied'))
      onClose()
    } catch {
      toast.error(t('Could not copy image'), t('Clipboard was blocked.'))
    } finally {
      setCopying(false)
    }
  }

  return (
    <Modal
      open
      width={610}
      title={t('Prepare image')}
      onClose={copying ? undefined : onClose}
      footer={
        <div className="flex justify-end gap-2 p-3">
          <Button variant="secondary" disabled={copying} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button disabled={!current || copying} onClick={() => void copy()}>
            {t('Copy image')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4">
        <p className="text-sm text-secondary">
          {t('Check the text for private details before copying the image.')}
        </p>
        <label className="block space-y-1 text-sm">
          <span>{t('Text')}</span>
          <textarea
            className={fieldClass + ' w-full resize-y p-2'}
            dir="auto"
            rows={4}
            disabled={copying}
            value={draft}
            onChange={(event) => edit(event.target.value)}
          />
        </label>
        <div
          aria-live="polite"
          className="flex flex-wrap justify-between gap-2 text-xs text-secondary"
        >
          <span>
            {size} / {CONCLUSION_LIMIT}
          </span>
          {tooLong && <span>{t('This text is too long to review. Shorten it first.')}</span>}
          {privateDetail && <span>{t('Remove links, email addresses or keys to continue.')}</span>}
        </div>
        {current && (
          <img
            alt={t('Preview')}
            src={current.url}
            className="w-full rounded-lg border border-line-control"
          />
        )}
        {canRender && !current && !failed && <p role="status">{t('Loading…')}</p>}
        {canRender && !current && failed && (
          <Button variant="secondary" onClick={() => setRetry(retry + 1)}>
            {t('Try again')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
