import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { SectionHeader } from './shared'

type Action = Parameters<typeof api.nativeControl>[0]
type Status = Awaited<ReturnType<typeof api.nativeControl>>

export function NativeControlSection() {
  const [status, setStatus] = useState<Status>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!window.api?.nativeControl) return
    let mounted = true
    const refresh = () => {
      void api
        .nativeControl('status')
        .then((current) => {
          if (mounted) setStatus(current)
        })
        .catch(() => {})
    }

    refresh()
    const interval = setInterval(refresh, 1500)

    return () => {
      mounted = false
      clearInterval(interval)
    }
  }, [])

  const act = async (action: Action) => {
    setBusy(true)
    try {
      setStatus(await api.nativeControl(action))
    } catch (error) {
      toast.apiError(t('Could not update computer control'), error)
    } finally {
      setBusy(false)
    }
  }

  if (!status || (!status.installed && !status.mac)) return null

  return (
    <div className="mt-8 space-y-4">
      {status.installed && (
        <section>
          <SectionHeader
            title={t('Chrome profile')}
            description={status.connected ? t('Connected') : t('Disconnected')}
          />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void act('open')}>
              {t('Open extension folder')}
            </Button>
            {status.connected ? (
              <Button disabled={busy} onClick={() => void act('disconnect')}>
                {t('Disconnect')}
              </Button>
            ) : (
              <Button disabled={busy} onClick={() => void act('pair')}>
                {t('Copy pairing invitation')}
              </Button>
            )}
          </div>
        </section>
      )}
      {status.mac && (
        <section>
          <h3 className="mb-2 text-sm font-medium">{t('macOS keyboard control')}</h3>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void act('accessibility')}>
              {t('Ask for access')}
            </Button>
            <Button disabled={busy} onClick={() => void act('foreground')}>
              {status.foreground
                ? t('Disable foreground keyboard input')
                : t('Allow foreground keyboard input')}
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
