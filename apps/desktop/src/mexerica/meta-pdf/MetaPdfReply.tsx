import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { coverageText } from './copy'

import type { MetaPdfOffer, MetaPdfResult } from '../../../shared/mexerica/meta-pdf'

/** Meta's answer for this window only: closing it is the end, nothing goes to the history. */
export function MetaPdfReply({
  offer,
  result,
  onClose,
}: {
  offer: MetaPdfOffer
  result: MetaPdfResult
  onClose: () => void
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.text)
      toast.success(t('Copied'))
    } catch {
      toast.error(t('Could not copy'))
    }
  }

  return (
    <>
      <ModalBody className="space-y-3">
        <p className="text-[12px] text-tertiary">
          {offer.file.name} · {coverageText(result.coverage)}
        </p>
        <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-[13px] leading-5 text-main">
          {result.text || t('Meta returned no text.')}
        </p>
        {result.sources.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[12.5px] font-medium text-main">{t('Sources Meta pointed to')}</h3>
            <p className="text-[12px] leading-5 text-tertiary">
              {t('These pages and excerpts come from Meta and were not checked against the PDF.')}
            </p>
            <ul className="space-y-2">
              {result.sources.map((source, index) => (
                <li key={index} className="rounded-lg bg-surface-sunken p-2.5">
                  <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-secondary">
                    <span className="tabular-nums">{t('Page {page}', { page: source.page })}</span>
                    <span>·</span>
                    <span>{source.kind === 'visual' ? t('Image') : t('Text')}</span>
                    <span>·</span>
                    <span className="text-status-warning">{t('Not checked')}</span>
                  </p>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-[12.5px] text-main">
                    {source.excerpt}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </ModalBody>
      <ModalFooter status={t('Not saved in the chat history.')}>
        <Button variant="ghost" size="sm" onClick={() => void copy()}>
          {t('Copy answer')}
        </Button>
        <Button size="sm" onClick={onClose}>
          {t('Close')}
        </Button>
      </ModalFooter>
    </>
  )
}
