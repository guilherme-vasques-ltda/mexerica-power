import { SummarySection } from '../../components/agent/summary/SummarySection'
import { StatusRulesList } from '../plan-status-approval/StatusControls'
import { ReadFailed } from '../whatsapp/ReadFailed'
import { SwitchRow } from '../whatsapp/WhatsappTranscription'

import { botToolsText } from './texts'
import { useBotTools, useBotToolsChange, useBotToolsOffer } from './use-bot-tools'

import type { StatusRules } from '../plan-status-approval/StatusControls'
import type { BotTools } from './client'

/**
 * The Bot panel's "Bot tools" card, for the Bot's owner only and only where the server announces
 * them; an older server, a 404 on the bot's route or someone else's Bot shows nothing.
 */
export function BotToolsSection({
  teamId,
  bot,
  owned,
  planStatus,
}: {
  teamId: string
  bot: string
  owned: boolean
  planStatus?: StatusRules
}) {
  const offer = useBotToolsOffer(owned)
  const read = useBotTools(teamId, bot, owned && offer !== null)
  const change = useBotToolsChange(teamId, bot)
  const tools = read.data

  if (!owned || (!planStatus && (!offer || (!tools && !read.isError)))) return null
  const save = (next: Partial<BotTools>) => tools && change.mutate({ ...tools, ...next })
  const failed = offer && read.isError && (
    <ReadFailed text={botToolsText.readFailed()} onRetry={() => void read.refetch()} />
  )

  return (
    <SummarySection title={botToolsText.title()}>
      {offer && tools ? (
        <div className="space-y-3">
          <p className="text-xs text-secondary">{botToolsText.whoPays()}</p>
          <SwitchRow
            label={botToolsText.transcription()}
            checked={tools.transcription}
            disabled={change.isPending}
            onChange={(on) => save({ transcription: on })}
          />
          {offer.translation && (
            <SwitchRow
              label={botToolsText.translation()}
              checked={tools.translation}
              disabled={change.isPending}
              onChange={(on) => save({ translation: on })}
            />
          )}
        </div>
      ) : (
        failed
      )}
      {planStatus && <StatusRulesList {...planStatus} />}
    </SummarySection>
  )
}
