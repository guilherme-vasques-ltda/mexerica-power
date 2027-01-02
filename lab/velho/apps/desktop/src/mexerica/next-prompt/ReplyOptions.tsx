import { useId } from 'react'

import { MenuCheckboxItem } from '../../components/ui/menu-extras'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { useReplySwitch } from './replies'

/** Account-wide switch and cost notice in the Bot suggestion menu. */
export function ReplyOptions({ teamId, onOff }: { teamId: string; onOff: () => void }) {
  const hintId = useId()
  const { value, saving, set } = useReplySwitch(teamId)

  async function change(enabled: boolean) {
    const saved = await set(enabled).catch(() => null)

    if (!saved || saved.enabled) return
    announce(t('Suggested replies are off. You can turn them on again in Settings.'))
    onOff()
  }

  return (
    <>
      <MenuCheckboxItem
        checked={value?.enabled ?? true}
        disabled={saving}
        onCheckedChange={(next) => void change(next)}
        describedBy={hintId}
      >
        {saving ? t('Saving…') : t('Suggest replies in my Bot chats')}
      </MenuCheckboxItem>
      <p id={hintId} className="px-2.5 pb-1.5 pt-1 text-[12px] text-tertiary">
        {t(
          'Suggestions are written by the AI you connected with your key, and count toward its use. Choosing one only fills the message box.',
        )}
      </p>
    </>
  )
}
