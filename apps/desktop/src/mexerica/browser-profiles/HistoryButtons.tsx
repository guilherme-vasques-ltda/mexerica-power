// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { ExternalLink, ArrowLeft, ArrowRight, RotateCw, X } from 'lucide-react'
import { t } from '../../i18n'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'
export function HistoryButtons({
  nav,
  ready,
  loading,
  buttonClass,
  viewRef,
}: {
  nav: { back: boolean; forward: boolean }
  ready: boolean
  loading: boolean
  buttonClass: string
  viewRef: RefObject<WebviewTag | null>
}) {
  return (
    <>
      <button
        type="button"
        className={buttonClass}
        disabled={!nav.back}
        onClick={() => viewRef.current?.goBack()}
        aria-label={t('Back')}
      >
        <ArrowLeft className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={!nav.forward}
        onClick={() => viewRef.current?.goForward()}
        aria-label={t('Forward')}
      >
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={!ready}
        onClick={() => (loading ? viewRef.current?.stop() : viewRef.current?.reload())}
        aria-label={loading ? t('Stop loading') : t('Reload page')}
      >
        {loading ? <X className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
      </button>
    </>
  )
}

export function ExternalPageButton({
  viewRef,
  ready,
  buttonClass,
}: {
  viewRef: RefObject<WebviewTag | null>
  ready: boolean
  buttonClass: string
}) {
  return (
    <Tooltip content={t('Open in external browser')} side="bottom">
      <button
        type="button"
        className={buttonClass}
        disabled={!ready}
        onClick={() => {
          const currentUrl = viewRef.current?.getURL()

          if (currentUrl && /^https?:\/\//i.test(currentUrl)) {
            void api.appOpenExternal(currentUrl).catch(() => {
              toast.error(t('Could not open the external browser'))
            })
          }
        }}
        aria-label={t('Open in external browser')}
      >
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
  )
}
