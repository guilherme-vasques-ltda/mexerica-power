import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BROWSER_HOME_URL } from '../../lib/browserUrl'
import { zoomPage } from './dock'
import { library, cleanUrl, saveLibrary } from './library'
import type { Action } from './ProfileMenu'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'
export function BrowserData({
  address,
  view,
  guestId,
  id,
  tabId,
  busy,
  persistent,
  run,
}: {
  address: string
  view: RefObject<WebviewTag | null>
  guestId: number | null
  id: string
  tabId: string
  busy: boolean
  persistent: boolean
  run: (action: Action) => Promise<void>
}) {
  const origin = URL.parse(address)?.origin
  const [zoom, setZoom] = useState(() =>
    view.current && guestId ? view.current.getZoomFactor() : 1,
  )
  const [prefs, setPrefs] = useState(() => library(id))

  function adjust(change: number) {
    const value = Math.min(3, Math.max(0.5, Math.round((zoom + change) * 10) / 10))

    view.current?.setZoomFactor(value)
    zoomPage(tabId, value)
    setZoom(value)
  }
  function edit(patch: { engine?: string; home?: string }) {
    try {
      const next = { ...library(id), ...patch }

      saveLibrary(id, next)
      setPrefs(next)
    } catch (err) {
      toast.apiError(t('Could not save profile'), err, { fallback: t('Try again.') })
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span>{t('Zoom')}</span>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label={t('Zoom out')}
          onClick={() => adjust(-0.1)}
        >
          <Minus className="size-3" />
        </Button>
        <span>{Math.round(zoom * 100)}%</span>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label={t('Zoom in')}
          onClick={() => adjust(0.1)}
        >
          <Plus className="size-3" />
        </Button>
      </div>
      {persistent && (
        <>
          <AppSelect
            ariaLabel={t('Search engine')}
            value={prefs.engine ?? 'Google'}
            onValueChange={(engine) => edit({ engine })}
            options={['Google', 'DuckDuckGo', 'Bing'].map((value) => ({
              value,
              label: value,
            }))}
          />
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {t('Home page')} · {prefs.home ?? BROWSER_HOME_URL}
            </span>
            <Button
              size="xs"
              variant="secondary"
              disabled={!cleanUrl(address)}
              onClick={() => edit({ home: cleanUrl(address) })}
            >
              {t('Save')}
            </Button>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void run({ action: 'clear' })}
        >
          {t('Clear cache')}
        </Button>
        {guestId && origin && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void run({ action: 'forget', guest: guestId, origin })}
          >
            {t('Forget site')}
          </Button>
        )}
      </div>
      {guestId && origin?.startsWith('https://') && (
        <>
          <p>
            {t('Permissions')} · {t('Allow the next request within one minute.')}
          </p>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['media', t('Camera and microphone')],
                ['notifications', t('Notifications')],
                ['geolocation', t('Location')],
                [null, t('Revoke')],
              ] as const
            ).map(([key, text]) => (
              <Button
                variant="secondary"
                key={text}
                size="xs"
                disabled={busy}
                onClick={() =>
                  void run({ action: 'permit', guest: guestId, origin, permission: key })
                }
              >
                {text}
              </Button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
