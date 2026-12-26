import { SlidersHorizontal } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Kbd } from '../../components/ui/kbd'
import { Menu, MenuContent, MenuTrigger } from '../../components/ui/menu'
import { MenuCheckboxItem } from '../../components/ui/menu-extras'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { useReplySwitch } from './replies'
import { UseSuggestion } from './UseSuggestion'

import type { ReplyOffer } from './replies'
import type { KeyboardEvent } from 'react'

/** The suggested next message's row when a Bot wrote: up to three replies, each one filling the box. */
export function ReplyOptions({
  replies,
  onUse,
  onDismiss,
  onOff,
}: {
  replies: ReplyOffer
  onUse: (text: string) => void
  onDismiss: () => void
  onOff: () => void
}) {
  const hintId = useId()
  const { value, saving, set } = useReplySwitch(replies.teamId)

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.preventDefault()
    e.stopPropagation()
    onDismiss()
  }

  async function change(enabled: boolean) {
    const saved = await set(enabled).catch(() => null)

    if (!saved || saved.enabled) return
    announce(t('Suggested replies are off. You can turn them on again in Settings.'))
    onOff()
  }

  return (
    <div
      role="group"
      aria-label={t('Suggested replies')}
      onKeyDown={onKeyDown}
      className="mb-2 min-w-0 text-[12px] text-tertiary"
    >
      <div className="mb-1 flex min-w-0 flex-wrap items-center gap-1">
        <p className="min-w-0 flex-1 basis-32 break-words">
          {t('Suggested replies')}
          <span aria-hidden> · </span>
          {t('These suggestions use your own AI.')}
        </p>
        <UseSuggestion text={replies.options[0]} onUse={onUse} />
        <Button variant="ghost" size="xs" onClick={onDismiss}>
          {t('Dismiss')}
          <span aria-hidden>
            <Kbd combo="esc" />
          </span>
        </Button>
        <Menu>
          <MenuTrigger
            render={
              <IconButton size="sm" label={t('Suggestion options')} icon={<SlidersHorizontal />} />
            }
          />
          <MenuContent side="top" align="end" className="w-72">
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
          </MenuContent>
        </Menu>
      </div>
      <div className="flex flex-wrap gap-1.5 empty:hidden">
        {replies.options.slice(1).map((text) => (
          <Button
            key={text}
            variant="secondary"
            size="xs"
            className="h-auto min-h-7 max-w-full whitespace-normal py-1 text-start"
            onClick={() => onUse(text)}
          >
            <span dir="auto" className="min-w-0 break-words">
              {text}
            </span>
          </Button>
        ))}
      </div>
    </div>
  )
}
