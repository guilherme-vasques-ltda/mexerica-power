import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { microphoneHelp } from './dictationSessionHelpers'
import { allowMicrophoneNames, listMicrophones, saveMicrophone, useMicrophone } from './microphone'
import { SettingsCard, SettingsRow } from './SettingsCard'

import type { Microphone, MicrophoneList } from './microphone'

const SYSTEM = 'system'

/** The connected microphones, read again when one is connected or disconnected. */
function useMicrophoneList() {
  const [list, setList] = useState<MicrophoneList | 'failed' | null>(null)
  const latest = useRef(0)
  const refresh = useCallback(async () => {
    const mine = ++latest.current
    const next = await listMicrophones().catch(() => 'failed' as const)

    if (mine === latest.current) setList(next)
  }, [])

  useEffect(() => {
    const devices = navigator.mediaDevices as MediaDevices | undefined
    const changed = () => void refresh()

    changed()
    devices?.addEventListener('devicechange', changed)

    return () => {
      latest.current += 1
      devices?.removeEventListener('devicechange', changed)
    }
  }, [refresh])

  return { list, refresh }
}

function microphoneOptions(devices: Microphone[], choice: Microphone | null, away: boolean) {
  const name = ({ label }: Microphone, n: number) => label || t('Microphone {n}', { n })
  const options = devices.map((device, index) => ({
    value: device.id,
    label: name(device, index + 1),
  }))

  if (choice && !devices.some(({ id }) => id === choice.id)) {
    const label = choice.label || t('Chosen microphone')

    options.unshift({
      value: choice.id,
      label: away ? t('{name} (not connected)', { name: label }) : label,
    })
  }

  return [{ value: SYSTEM, label: t('System default') }, ...options]
}

/** Settings > Voice: the microphone for dictation, meetings and live calls on this computer. */
export function MicrophoneSetting() {
  const choice = useMicrophone()
  const { list, refresh } = useMicrophoneList()
  const read = list === 'failed' ? null : list
  const devices = read?.devices ?? []
  // Only a complete list proves that the chosen one is away.
  const away = Boolean(
    choice && read && !read.hidden && !devices.some((device) => device.id === choice.id),
  )

  function choose(value: string) {
    const picked = devices.find((device) => device.id === value)

    if (value === SYSTEM) saveMicrophone(null)
    else if (picked) saveMicrophone(picked)
  }

  async function showNames() {
    try {
      await allowMicrophoneNames()
      await refresh()
    } catch (cause) {
      toast.error(t('Could not show the names'), microphoneHelp(cause))
    }
  }

  return (
    <SettingsCard
      footer={t(
        'This choice stays on this computer. A change applies the next time you record or call.',
      )}
    >
      <SettingsRow
        label={t('Microphone')}
        description={
          away ? (
            <span role="status" className="text-warning">
              {t(
                'Not connected. Connect it or choose another one: the app will not record with a different microphone.',
              )}
            </span>
          ) : (
            t('For dictation, meeting recordings and live calls.')
          )
        }
        control={
          <AppSelect
            size="sm"
            className="w-64 max-w-full"
            value={choice?.id ?? SYSTEM}
            options={microphoneOptions(devices, choice, away)}
            onValueChange={choose}
            ariaLabel={t('Microphone')}
          />
        }
      >
        {read?.hidden && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
            <span className="min-w-0 flex-1 basis-48">
              {t(
                'The system hides the names until you allow the microphone. It opens for a moment and nothing is recorded.',
              )}
            </span>
            <Button size="xs" variant="secondary" onClick={() => void showNames()}>
              {t('Show names')}
            </Button>
          </div>
        )}
        {read && !read.hidden && devices.length === 0 && (
          <p className="text-[12px] text-secondary">{t('No microphone was found.')}</p>
        )}
        {list === 'failed' && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
            <span className="min-w-0 flex-1 basis-48">{t('Could not read the microphones.')}</span>
            <Button size="xs" variant="secondary" onClick={() => void refresh()}>
              {t('Try again')}
            </Button>
          </div>
        )}
      </SettingsRow>
    </SettingsCard>
  )
}
