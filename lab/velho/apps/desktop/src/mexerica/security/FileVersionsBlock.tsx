// Settings › Security: the copies of files kept with each Bot reply to undo it (MEP-1305). Turning
// it off stops keeping new ones; erasing asks first in the destructive dialog.
import { History, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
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
    const reply = await askCheckpoints({ kind: 'erase' })

    if (reply?.erased) toast.success(t('Kept versions erased.'))
    else toast.error(t('Could not erase the kept versions. Try again.'))
    read()
  }

  return (
    <SecurityBlock
      title={t('File versions')}
      description={t('Versions stay only on this computer, for 7 days.')}
    >
      <SecurityRow
        icon={History}
        name={t('Keep file versions with each Bot reply')}
        detail={t('Lets you undo what a Bot changed in your files.')}
        action={
          <Switch
            checked={settings.keep}
            label={t('Keep file versions with each Bot reply')}
            onChange={(on) => void keep(on)}
          />
        }
      />
      <SecurityRow
        icon={Trash2}
        name={t('Kept versions')}
        detail={t('{size} in use', { size: formatSize(settings.usedBytes, locale) })}
        action={
          <Button
            variant="ghost"
            size="xs"
            disabled={settings.usedBytes === 0}
            onClick={() => setConfirming(true)}
          >
            {t('Erase versions')}
          </Button>
        }
      />
      <AppAlertDialog
        open={confirming}
        title={t('Erase every kept version?')}
        description={t('You can no longer undo earlier Bot replies.')}
        confirmLabel={t('Erase versions')}
        destructive
        onConfirm={erase}
        onClose={() => setConfirming(false)}
      />
    </SecurityBlock>
  )
}
