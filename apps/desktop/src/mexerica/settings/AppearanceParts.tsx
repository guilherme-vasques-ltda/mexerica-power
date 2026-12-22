import { useEffect } from 'react'

import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { BriefSettings } from '../berga/BriefSettings'
import { useBergaEnabled } from '../berga/queries'
import { useBrief } from '../berga/useBrief'
import { NextPromptPreference } from '../next-prompt/NextPromptPreference'
import { ReplySuggestionsPreference } from '../next-prompt/ReplySuggestionsPreference'
import { BotReactionsSection } from '../reactions/BotReactionsSection'
import { BOT_REACTIONS_SECTION } from '../reactions/settings-nav'
import { TurnChangesPreference } from '../turn-changes/TurnChangesPreference'
import { WindowCapturePreference } from '../window-capture/WindowCapturePreference'

import { ActivityDetailPreference } from './ActivityDetailPreference'
import { BotFixPreference } from './BotFixPreference'
import { APPEARANCE_PARTS, NOTICES_SECTION } from './catalog'
import { ContentMinimapPreference } from './ContentMinimapPreference'
import { ConversationLifecyclePreference } from './ConversationLifecyclePreference'
import { PromptLinkPreference } from './PromptLinkPreference'
import { TimeFormatPreference } from './TimeFormatPreference'

import type { ReactNode } from 'react'

function NoticesSection({
  teamId,
  userId,
  sub,
}: {
  teamId: string
  userId: string
  sub?: boolean
}) {
  const { brief, write } = useBrief({ teamId, userId }, true)

  return (
    <div>
      <SectionHeader
        sub={sub}
        title={t('Notices and focus')}
        description={t('When Berga tells you something, and when it waits.')}
      />
      {brief.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {brief.isError && (
        <LoadFailed
          message={t('Could not load your notices.')}
          onRetry={() => void brief.refetch()}
        />
      )}
      {brief.data && (
        <BriefSettings
          brief={brief.data}
          pending={write.isPending}
          onChange={(prefs) => write.mutate({ kind: 'prefs', prefs })}
        />
      )}
    </div>
  )
}

/** Appearance, then Notices and focus and Bot reactions and emoji, in the order Settings listed them. */
export function AppearanceWithParts({
  teamId,
  userId,
  anchor,
  appearance,
}: {
  teamId: string | undefined
  userId: string
  anchor: string | undefined
  appearance: ReactNode
}) {
  const berga = useBergaEnabled(teamId)

  useEffect(() => {
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' })
  }, [anchor, berga])

  return (
    <div className="space-y-10">
      <div>
        {appearance}
        <TimeFormatPreference />
        <ContentMinimapPreference />
        <ConversationLifecyclePreference />
        <TurnChangesPreference />
        <ActivityDetailPreference />
        <NextPromptPreference />
        <ReplySuggestionsPreference teamId={teamId} />
        <WindowCapturePreference />
        <BotFixPreference />
        <PromptLinkPreference />
      </div>
      {teamId && berga && (
        <div id={APPEARANCE_PARTS[NOTICES_SECTION]}>
          <NoticesSection sub teamId={teamId} userId={userId} />
        </div>
      )}
      <div id={APPEARANCE_PARTS[BOT_REACTIONS_SECTION]}>
        <BotReactionsSection sub userId={userId} />
      </div>
    </div>
  )
}
