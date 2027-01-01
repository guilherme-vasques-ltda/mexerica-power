import { Gavel } from 'lucide-react'
import { useContext, useState } from 'react'

import { DECISION_ID, DECISION_TOOL } from '../../../shared/mexerica/project-decisions'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { BergaScreenContext } from '../berga/screen/context'
import { BergaMenuEntry } from '../berga/screen/menuEntries'
import { objectOf, payloadOf } from '../chat/tool-payload'
import { shortToolName } from '../tool-labels'

import { DecisionExplorer } from './DecisionExplorer'
import { useCapability } from './queries'

import type { Tab } from '../../components/agent/panel/model'

function decisionOffer(message: Tab['messages'][number]) {
  if (message.role !== 'assistant' || message.turnOrigin || message.stoppedByUser) return
  for (const part of message.parts.toReversed()) {
    if (
      part.type !== 'tool' ||
      part.state !== 'output-available' ||
      part.subagent ||
      part.parentToolUseId
    )
      continue
    const args = objectOf(part.input)
    const dispatched = args?.tool === DECISION_TOOL
    const output = payloadOf(part.output)

    if (
      (dispatched || shortToolName(part.toolName) === DECISION_TOOL) &&
      output?.status === 'decision_card'
    ) {
      const detail = dispatched ? objectOf(args.arguments) : args
      const id = (value: unknown) =>
        typeof value === 'string' && DECISION_ID.test(value) ? value : undefined

      return {
        prepare: output.action === 'prepare',
        initialProject: id(output.projectId),
        initialDecision: id(output.decisionId),
        initialVersion: typeof output.version === 'number' ? output.version : undefined,
        subject: typeof detail?.subject === 'string' ? detail.subject : undefined,
      }
    }
  }
}

const revealed = (node: HTMLElement | null) => node?.scrollIntoView?.({ block: 'nearest' })

export function ChatDecisions({
  teamId,
  userId,
  tab,
}: {
  teamId: string
  userId: string
  tab: Tab
}) {
  const enabled = useCapability(teamId, 'decisions')
  const [manual, setManual] = useState(false)
  const inMenu = useContext(BergaScreenContext)

  if (!enabled || tab.slackThread || tab.botTopicOf) return null
  const delivered = tab.streaming ? tab.messages.slice(0, -1) : tab.messages
  const offers = delivered.flatMap((message) => {
    const offer = decisionOffer(message)

    return offer ? [{ id: message.id, ...offer }] : []
  })
  const active = offers.at(-1)
  const past = offers.slice(0, -1).filter((offer) => offer.initialDecision)
  const key = `${teamId}:${userId}:${tab.sessionId}`

  return (
    <section className="space-y-2 py-1 text-[13px]" aria-label={t('Project decisions')}>
      {active && (
        <DecisionExplorer
          key={`${key}:${active.id}`}
          teamId={teamId}
          userId={userId}
          {...active}
          prepare={active.prepare && active.id === tab.messages.at(-1)?.id && !tab.streaming}
        />
      )}
      {past.length > 0 && (
        <details className="space-y-2">
          <summary className="cursor-pointer text-secondary">{t('Earlier decision cards')}</summary>
          {past.slice(-12).map(({ id, ...offer }) => (
            <details key={id} className="rounded-lg bg-surface-sunken p-2">
              <summary className="cursor-pointer">{t('Decision card')}</summary>
              <DecisionExplorer
                key={`${key}:${id}`}
                teamId={teamId}
                userId={userId}
                {...offer}
                prepare={false}
                fixedProject
              />
            </details>
          ))}
        </details>
      )}
      {!active && inMenu && (
        <BergaMenuEntry
          id="decisions"
          label={t('Project decisions')}
          selected={manual}
          icon={<Gavel aria-hidden className="size-3.5" />}
          onSelect={() => setManual(!manual)}
        />
      )}
      {!active && !inMenu && (
        <Button size="sm" variant="ghost" aria-expanded={manual} onClick={() => setManual(!manual)}>
          {t('Project decisions')}
        </Button>
      )}
      {!active && manual && !inMenu && (
        <DecisionExplorer key={key} teamId={teamId} userId={userId} />
      )}
      {!active && manual && inMenu && (
        // Opened from the + menu it lands below the fold, so it is brought into view.
        <div ref={revealed}>
          <DecisionExplorer key={key} teamId={teamId} userId={userId} />
        </div>
      )}
    </section>
  )
}
