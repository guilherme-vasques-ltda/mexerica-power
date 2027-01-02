import { SlidersHorizontal, X } from 'lucide-react'
import { Fragment, useId } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { MenuCheckboxItem } from '../../components/ui/menu-extras'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { useNextPromptGeneration } from './generation'
import { dismissNextPrompt } from './offer'
import { setShowsNextPrompt, useShowsNextPrompt } from './preference'
import { ReplyOptions } from './ReplyOptions'
import { SuggestionKeys, UseSuggestion } from './UseSuggestion'

import type { NextPromptCapability } from '../../../shared/mexerica/next-prompt'
import type { NextPromptSession } from './generation'
import type { NextPromptOffer } from './offer'
import type { ReplyOffer } from './replies'
import type { KeyboardEvent, RefObject } from 'react'

/** The suggestion and the editor share a grid cell. Only the controls intercept clicks. */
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
  const hideHintId = useId()
  const generationHintId = useId()
  const accountId = useCurrentUser()?.id
  const shows = useShowsNextPrompt()
  const generation = useNextPromptGeneration(session, capability)
  const shown = offer && generation.enabled ? offer : null

  function focusEditor() {
    editorRef.current?.focus()
  }

  function acceptSuggestion(current: NextPromptOffer, text?: string) {
    focusEditor()
    onAct(current, true, text)
  }

  function dismiss(current: NextPromptOffer) {
    onAct(current, false)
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

  if (!shown) {
    if (!idle || !generation.canManage || generation.enabled) return null

    return (
      <div className="col-start-1 row-start-1 mb-1.5 flex min-w-0 items-center gap-2 text-[12px] text-tertiary">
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

  const primary = () => acceptSuggestion(shown, replies?.options[0])
  const alternatives = replies?.options.slice(1) ?? []

  return (
    <div
      role="group"
      aria-label={replies ? t('Suggested replies') : t('Suggested next message')}
      onKeyDown={onKeyDown}
      className="@container pointer-events-none z-20 col-start-1 row-start-2 min-w-0 select-none px-1.5 text-[12px] text-tertiary"
    >
      <div className="flex min-w-0 items-start gap-1">
        <UseSuggestion text={shown.text} onUse={primary} />
        <div className="pointer-events-auto ms-auto flex shrink-0 items-center">
          <IconButton
            size="sm"
            label={t('Dismiss')}
            shortcut="esc"
            icon={<X />}
            onClick={() => dismiss(shown)}
          />
          <Menu>
            <MenuTrigger
              render={
                <IconButton
                  size="sm"
                  label={t('Suggestion options')}
                  icon={<SlidersHorizontal />}
                />
              }
            />
            <MenuContent side="top" align="end" className="w-72">
              <MenuItem hint={<SuggestionKeys />} onClick={primary}>
                {t('Use suggestion')}
              </MenuItem>
              {replies ? (
                <ReplyOptions teamId={replies.teamId} onOff={focusEditor} />
              ) : (
                <>
                  <MenuCheckboxItem
                    checked={shows}
                    onCheckedChange={setShows}
                    describedBy={hideHintId}
                  >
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
                        {t(
                          'Turning off generation stops new suggestions for everyone in this Task.',
                        )}
                      </p>
                    )}
                  </div>
                </>
              )}
            </MenuContent>
          </Menu>
        </div>
      </div>
      {alternatives.length > 0 && (
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-1 @[400px]:flex">
          <span aria-hidden className="row-span-2">
            {t('or')}
          </span>
          {alternatives.map((text, index) => (
            <Fragment key={text}>
              {index > 0 && (
                <span aria-hidden className="hidden @[400px]:inline">
                  ·
                </span>
              )}
              <Button
                variant="ghost"
                size="xs"
                className="pointer-events-auto h-auto min-h-6 min-w-0 justify-start whitespace-normal px-1.5 text-start text-tertiary"
                onClick={() => acceptSuggestion(shown, text)}
              >
                <span dir="auto" className="min-w-0 break-words">
                  {text}
                </span>
              </Button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
