import { CheckCircle2 } from 'lucide-react'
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
  const [asked, setAsked] = useState(false)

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
      if (action === 'accessibility') setAsked(true)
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
          {!status.connected && (
            <p className="mb-3 text-[13px] text-secondary">
              {t(
                'To connect, load the extension in Chrome, copy the invitation and paste it in the extension within 60 seconds. The connection lasts up to 15 minutes and ends when Nuphos closes.',
              )}
            </p>
          )}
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
      {status.mac && <MacKeyboard status={status} busy={busy} asked={asked} act={act} />}
    </div>
  )
}

function MacKeyboard({
  status,
  busy,
  asked,
  act,
}: {
  status: Status
  busy: boolean
  /** Ask for access was clicked here, so a grant that is still off may need a restart. */
  asked: boolean
  act: (action: Action) => Promise<void>
}) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium">{t('macOS keyboard control')}</h3>
      <p className="mb-2 flex items-center gap-1.5 text-[13px] text-secondary">
        {status.accessibility && <CheckCircle2 className="size-4 text-success" />}
        {t('Accessibility')}: {status.accessibility ? t('On') : t('Off')}
      </p>
      {!status.accessibility && (
        <p className="mb-3 text-[13px] text-secondary">
          {t(
            'Turn on Nuphos in System Settings → Privacy & Security → Accessibility. This screen updates by itself. If it still shows Off, quit and reopen Nuphos.',
          )}
        </p>
      )}
      {!status.accessibility && asked && (
        <p className="mb-3 text-[13px] text-secondary">
          {t(
            'Don’t see Nuphos in the list? Click +, confirm with Touch ID or your password, choose Nuphos in Applications, and turn it on. If an old Nuphos is listed, select it and click − to remove it.',
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!status.accessibility && (
          <Button disabled={busy} onClick={() => void act('accessibility')}>
            {t('Ask for access')}
          </Button>
        )}
        {!status.accessibility && asked && (
          <>
            <Button variant="secondary" onClick={() => void api.appRelaunch()}>
              {t('Quit and reopen Nuphos')}
            </Button>
            <Button variant="ghost" onClick={() => void api.appRevealMacApp()}>
              {t('Show Nuphos in Finder')}
            </Button>
          </>
        )}
        <Button disabled={busy} onClick={() => void act('foreground')}>
          {status.foreground
            ? t('Disable foreground keyboard input')
            : t('Allow foreground keyboard input')}
        </Button>
      </div>
    </section>
  )
}
