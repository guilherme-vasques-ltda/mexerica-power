// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Tooltip } from '../../components/ui/tooltip'
import { ExternalLink, ArrowLeft, ArrowRight, RotateCw, X } from 'lucide-react'
import { t } from '../../i18n'
import { openInExternalBrowser } from '../browser-toolbar/openInExternalBrowser'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'
export function HistoryButtons({
  compact = false,
  tiny = false,
  nav,
  ready,
  loading,
  buttonClass,
  viewRef,
}: {
  /** A narrow toolbar keeps Forward in its menu. */
  compact?: boolean
  /** A tiny one keeps Reload there too. */
  tiny?: boolean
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
      {!compact && (
        <button
          type="button"
          className={buttonClass}
          disabled={!nav.forward}
          onClick={() => viewRef.current?.goForward()}
          aria-label={t('Forward')}
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
      {!tiny && (
        <button
          type="button"
          className={buttonClass}
          disabled={!ready}
          onClick={() => (loading ? viewRef.current?.stop() : viewRef.current?.reload())}
          aria-label={loading ? t('Stop loading') : t('Reload page')}
        >
          {loading ? <X className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
        </button>
      )}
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
        onClick={() => openInExternalBrowser(viewRef)}
        aria-label={t('Open in external browser')}
      >
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
  )
}
