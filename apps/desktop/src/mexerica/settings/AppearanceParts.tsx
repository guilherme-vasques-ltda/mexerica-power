import { useEffect } from 'react'

import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { BriefSettings } from '../berga/BriefSettings'
import { useBergaEnabled } from '../berga/queries'
import { useBrief } from '../berga/useBrief'
import { DetectCodePreference } from '../code-detect/DetectCodePreference'
import { ModelDetailsPreference } from '../model-catalog/ModelDetailsPreference'
import { NoticeSilenceRow } from '../notice-silence/NoticeSilenceRow'
import { useNoticeSilence } from '../notice-silence/useNoticeSilence'
import { NextPromptPreference } from '../next-prompt/NextPromptPreference'
import { ReplySuggestionsPreference } from '../next-prompt/ReplySuggestionsPreference'
import { PhrasePreference } from '../phrase-complete/PhrasePreference'
import { BotReactionsSection } from '../reactions/BotReactionsSection'
import { BOT_REACTIONS_SECTION } from '../reactions/settings-nav'
import { TurnChangesPreference } from '../turn-changes/TurnChangesPreference'
import { ReviewPreference } from '../video-review/ReviewPreference'

import { ConclusionImagePreference } from '../conclusion-image/ConclusionImagePreference'

import { ActivityDetailPreference } from './ActivityDetailPreference'
import { BotFixPreference } from './BotFixPreference'
import { APPEARANCE_PARTS, NOTICES_SECTION } from './catalog'
import { ContentMinimapPreference } from './ContentMinimapPreference'
import { ConversationLifecyclePreference } from './ConversationLifecyclePreference'
import { LiveReplyPreference } from './LiveReplyPreference'
import { PromptLinkPreference } from './PromptLinkPreference'
import { TimeFormatPreference } from './TimeFormatPreference'
import { WaitingTipsPreference } from './WaitingTipsPreference'

import type { ReactNode } from 'react'

function BergaNotices({ teamId, userId }: { teamId: string; userId: string }) {
  const { brief, write } = useBrief({ teamId, userId }, true)

  return (
    <>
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
          onUndoRule={(id) => write.mutate({ kind: 'undoRule', id })}
        />
      )}
    </>
  )
}

/** Appearance, then Notices and focus and Bot reactions and emoji, in the order Settings listed them. */
export function AppearanceWithParts({
  teamId,
  teamName,
  userId,
  anchor,
  appearance,
}: {
  teamId: string | undefined
  teamName?: string
  userId: string
  anchor: string | undefined
  appearance: ReactNode
}) {
  const berga = useBergaEnabled(teamId)
  const silence = useNoticeSilence()
  const notices = berga || silence.isError || silence.data?.supported === true

  useEffect(() => {
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' })
  }, [anchor, notices])

  return (
    <div className="space-y-10">
      <div>
        {appearance}
        <TimeFormatPreference />
        <ModelDetailsPreference />
        <ContentMinimapPreference />
        <ConversationLifecyclePreference />
        <TurnChangesPreference />
        <ActivityDetailPreference />
        <LiveReplyPreference />
        <DetectCodePreference />
        <WaitingTipsPreference />
        <ConclusionImagePreference />
        <NextPromptPreference />
        <ReplySuggestionsPreference teamId={teamId} teamName={teamName} />
        <PhrasePreference />
        <BotFixPreference />
        <PromptLinkPreference />
        <ReviewPreference />
      </div>
      {notices && (
        <div id={APPEARANCE_PARTS[NOTICES_SECTION]}>
          <SectionHeader
            sub
            title={t('Notices and focus')}
            description={
              berga && !silence.data?.supported
                ? t('When Berga tells you something, and when it waits.')
                : t('Choose when Mexerica alerts you.')
            }
          />
          <NoticeSilenceRow />
          {teamId && berga && <BergaNotices teamId={teamId} userId={userId} />}
        </div>
      )}
      <div id={APPEARANCE_PARTS[BOT_REACTIONS_SECTION]}>
        <BotReactionsSection sub userId={userId} />
      </div>
    </div>
  )
}
