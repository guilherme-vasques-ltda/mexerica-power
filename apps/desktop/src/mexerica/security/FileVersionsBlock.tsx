// Settings › Security: the copies of files kept each round to undo it (MEP-1305). Turning it off
// stops keeping new ones; erasing asks once more on the row itself, never in a window.
import { History, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { askCheckpoints } from '../chat/checkpoints/useCheckpoints'
import { formatSize } from '../files/contract'

import { SecurityBlock, SecurityRow } from './SecurityList'

import type { UndoSettings } from '../../../shared/mexerica/turn-undo-screen'

export function FileVersionsBlock() {
  const [settings, setSettings] = useState<UndoSettings | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const read = useCallback(() => {
    void askCheckpoints({ kind: 'settings' }).then(setSettings)
  }, [])

  useEffect(read, [read])
  if (!settings) return null

  const keep = async (on: boolean) => {
    const reply = await askCheckpoints({ kind: 'setKeep', keep: on })

    if (reply) setSettings(reply)
    else toast.error(t('Could not change this setting. Try again.'))
  }
  const erase = async () => {
    setBusy(true)
    const reply = await askCheckpoints({ kind: 'erase' })

    setBusy(false)
    setConfirming(false)
    if (reply?.erased) toast.success(t('Kept versions erased.'))
    else toast.error(t('Could not erase the kept versions. Try again.'))
    read()
  }

  return (
    <SecurityBlock
      title={t('File versions')}
      description={t(
        'Kept only on this computer. Each version stays 7 days; the copy of a file that did not change stays while you use the folder.',
      )}
    >
      <SecurityRow
        icon={History}
        name={t('Keep file versions each round')}
        detail={t('Lets you undo what a Bot changed in your files.')}
        action={
          <Switch
            checked={settings.keep}
            label={t('Keep file versions each round')}
            onChange={(on) => void keep(on)}
          />
        }
      />
      <SecurityRow
        icon={Trash2}
        name={confirming ? t('Erase every kept version?') : t('Kept versions')}
        detail={
          confirming
            ? t('You can no longer undo earlier rounds.')
            : t('{size} in use', { size: formatSize(settings.usedBytes, locale) })
        }
        action={
          confirming ? (
            <div className="flex gap-2">
              <Button variant="ghost" size="xs" onClick={() => setConfirming(false)}>
                {t('Cancel')}
              </Button>
              <Button variant="destructive" size="xs" disabled={busy} onClick={() => void erase()}>
                {t('Erase versions')}
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              disabled={settings.usedBytes === 0}
              onClick={() => setConfirming(true)}
            >
              {t('Erase versions')}
            </Button>
          )
        }
      />
    </SecurityBlock>
  )
}
