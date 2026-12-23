import { SlidersHorizontal } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Kbd } from '../../components/ui/kbd'
import { Menu, MenuContent, MenuTrigger } from '../../components/ui/menu'
import { MenuCheckboxItem } from '../../components/ui/menu-extras'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { useNextPromptGeneration } from './generation'
import { dismissNextPrompt } from './offer'
import { setShowsNextPrompt, useShowsNextPrompt } from './preference'
import { ReplyOptions } from './ReplyOptions'

import type { NextPromptCapability } from '../../../shared/mexerica/next-prompt'
import type { NextPromptSession } from './generation'
import type { NextPromptOffer } from './offer'
import type { ReplyOffer } from './replies'
import type { KeyboardEvent, RefObject } from 'react'

/**
 * The suggested next message's own row above the editor: a name that sets it
 * apart from example prompts, Use and Dismiss, and the menu that says how
 * showing (this device) differs from generating (the whole Task).
 */
export function NextPromptBar({
  offer,
  replies,
  capability,
  session,
  idle,
  editorRef,
  onAct,
}: {
  offer: NextPromptOffer | null
  /** In a Bot's chat, the replies the offer stands for; choosing any of them settles it. */
  replies?: ReplyOffer
  capability?: NextPromptCapability
  session?: NextPromptSession
  /** The composer is empty and free, so the "off in this Task" line may show. */
  idle: boolean
  editorRef: RefObject<HTMLDivElement | null>
  onAct: (offer: NextPromptOffer, insert: boolean, text?: string) => boolean
}) {
  const textId = useId()
  const hideHintId = useId()
  const generationHintId = useId()
  const accountId = useCurrentUser()?.id
  const shows = useShowsNextPrompt()
  const generation = useNextPromptGeneration(session, capability)
  const shown = offer && generation.enabled ? offer : null

  function focusEditor() {
    editorRef.current?.focus()
  }

  function use(current: NextPromptOffer, text?: string) {
    focusEditor()
    onAct(current, true, text)
  }

  function dismiss(current: NextPromptOffer) {
    if (onAct(current, false)) announce(t('Suggestion dismissed.'))
    focusEditor()
  }

  function setShows(next: boolean) {
    if (!accountId) return
    setShowsNextPrompt(accountId, next)
    if (!next) {
      announce(t('Suggestions hidden on this device. You can show them again in Settings.'))
      focusEditor()
    }
  }

  async function setGeneration(next: boolean) {
    const current = shown

    if ((await generation.setEnabled(next)) && !next && current) {
      dismissNextPrompt(current)
      focusEditor()
    }
  }

  const menu = (
    <Menu>
      <MenuTrigger
        render={
          <IconButton size="sm" label={t('Suggestion options')} icon={<SlidersHorizontal />} />
        }
      />
      <MenuContent side="top" align="end" className="w-72">
        <MenuCheckboxItem checked={shows} onCheckedChange={setShows} describedBy={hideHintId}>
          {t('Show on this device')}
        </MenuCheckboxItem>
        {generation.canManage && (
          <MenuCheckboxItem
            checked={generation.enabled}
            disabled={generation.saving}
            onCheckedChange={(next) => void setGeneration(next)}
            describedBy={generationHintId}
          >
            {generation.saving ? t('Saving…') : t('Generate in this Task')}
          </MenuCheckboxItem>
        )}
        <div className="space-y-1 px-2.5 pb-1.5 pt-1 text-[12px] text-tertiary">
          <p id={hideHintId}>
            {t(
              'Hiding only affects you on this device. It does not change what others see or reduce AI use.',
            )}
          </p>
          {generation.canManage && (
            <p id={generationHintId}>
              {t('Turning off generation stops new suggestions for everyone in this Task.')}
            </p>
          )}
        </div>
      </MenuContent>
    </Menu>
  )

  if (shown && replies)
    return (
      <ReplyOptions
        replies={replies}
        onUse={(text) => use(shown, text)}
        onDismiss={() => dismiss(shown)}
        onOff={focusEditor}
      />
    )
  if (!shown) {
    if (!idle || !generation.canManage || generation.enabled) return null

    return (
      <div className="mb-1.5 flex min-w-0 items-center gap-2 text-[12px] text-tertiary">
        <span className="min-w-0 flex-1 truncate">
          {t('Next-message suggestions are off in this Task.')}
        </span>
        <Button
          variant="ghost"
          size="xs"
          disabled={generation.saving}
          onClick={() => void generation.setEnabled(true)}
        >
          {generation.saving ? t('Saving…') : t('Turn on')}
        </Button>
      </div>
    )
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || e.defaultPrevented || !shown) return
    e.preventDefault()
    e.stopPropagation()
    dismiss(shown)
  }

  return (
    <div
      role="group"
      aria-label={t('Suggested next message')}
      onKeyDown={onKeyDown}
      className="mb-1.5 flex min-w-0 items-center gap-1 text-[12px] text-tertiary"
    >
      <span className="min-w-0 flex-1 truncate">{t('Suggested next message')}</span>
      <span id={textId} className="sr-only">
        {shown.text}
      </span>
      <Button variant="ghost" size="xs" aria-describedby={textId} onClick={() => use(shown)}>
        {t('Use')}
        <span aria-hidden>
          <Kbd combo="tab" />
        </span>
      </Button>
      <Button variant="ghost" size="xs" onClick={() => dismiss(shown)}>
        {t('Dismiss')}
        <span aria-hidden>
          <Kbd combo="esc" />
        </span>
      </Button>
      {menu}
    </div>
  )
}
