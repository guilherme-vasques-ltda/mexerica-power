// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { CornerUpLeft } from 'lucide-react'
import { useContext, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { answerProposal, readTower } from '../berga/client'
import { bergaKeys, towerQuery } from '../berga/queries'

import { ignoreOffer, ignoredOffers, specialistChoice } from './choice'

import { SpecialistDraft } from './draft-context'
import { enrolledSpecialistPilot, useSpecialistPilot } from './preference'
import { SpecialistReview } from './SpecialistReview'
import { answerTopic, topicQuery, topicReason } from './topic'
import { rememberOrigin, useOrigin } from './way-back'

import type { Offer } from './SpecialistReview'
import type { TopicSuggestion } from './topic-contract'

type Props = {
  teamId: string
  userId: string
  sessionId: string
  agentId?: string
  /** This conversation's name, for the way back from the specialist. */
  name?: string
  /** The Agent's last answer; empty while the person's request has none. */
  revision?: string
  onOpen?: (sessionId: string) => void
}

export function SpecialistChoice(props: Props) {
  const openDraft = useContext(SpecialistDraft)

  const enrollment = useSpecialistPilot(props.teamId, props.userId)

  return openDraft && enrollment ? (
    <OwnedChoice
      key={JSON.stringify([enrollment, props.sessionId, props.agentId])}
      enrollment={enrollment}
      {...props}
      openDraft={openDraft}
    />
  ) : null
}

function OwnedChoice({
  teamId,
  userId,
  sessionId,
  agentId,
  name,
  revision,
  onOpen,
  openDraft,
  enrollment,
}: Props & {
  enrollment: string
  openDraft: NonNullable<React.ContextType<typeof SpecialistDraft>>
}) {
  const self = agentId ?? sessionId
  const tower = useInfiniteQuery({ ...towerQuery(teamId, userId), retry: false }, queryClient)
  const topicOptions = topicQuery(teamId, userId, sessionId, revision)
  const topic = useQuery(topicOptions, queryClient)
  const origin = useOrigin(teamId, userId, self)
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(() => ignoredOffers(teamId, userId))
  const [reviewing, setReviewing] = useState<TopicSuggestion>()
  const [consulted, setConsulted] = useState<string>()
  const page = tower.isError ? undefined : tower.data?.pages[0]
  const scope = { sessionId, agentId }
  const comesBack = (botId: string) => botId === origin?.agentId
  const proposed = page && !topic.data?.answered && specialistChoice(page, scope, ignored)
  const entry = proposed && !comesBack(proposed.specialist.botId) ? proposed : undefined
  const suggested = page && !entry && !topic.isError ? topic.data?.suggestion : undefined
  // Text being reviewed stays on screen until the person closes it. The server still decides.
  const suggestion =
    reviewing ?? (suggested && !comesBack(suggested.botId) ? suggested : undefined)

  const dismiss = (id: string) => {
    ignoreOffer(teamId, userId, id)
    setIgnored(ignoredOffers(teamId, userId))
  }
  const continueWith = (botId: string, text: string) => {
    if (name) rememberOrigin(teamId, userId, botId, { sessionId, agentId: self, name })
    openDraft(botId, teamId, text)
  }
  const stillEnrolled = () => enrolledSpecialistPilot(teamId, userId) === enrollment

  let offer: React.ReactNode = null

  if (suggestion) {
    const { id, botId } = suggestion
    const answer: Offer['answer'] = async (choice, reviewed) => {
      await answerTopic(
        teamId,
        sessionId,
        choice === 'consult'
          ? { id, botId, action: 'consult', reviewed }
          : { id, botId, action: choice === 'stay' ? 'dismiss' : 'continue' },
      )

      return true
    }

    offer = (
      <SpecialistReview
        key={id}
        stillEnrolled={stillEnrolled}
        offer={{
          name: suggestion.name,
          note: topicReason(suggestion.reason),
          request: suggestion.excerpt,
          canConsult: suggestion.consultationAvailable,
          consultLimit: 1200,
          answer,
        }}
        onReview={(open) => setReviewing(open ? suggestion : undefined)}
        onSwitch={(text) => continueWith(botId, text)}
        onDone={(choice) => {
          queryClient.setQueryData(topicOptions.queryKey, { answered: true })
          if (choice === 'consult') setConsulted(revision)
        }}
      />
    )
  } else if (entry) {
    const { proposal, specialist } = entry
    const answer: Offer['answer'] = async (choice, _text, stillHere) => {
      const latest = specialistChoice(await readTower(teamId), scope, ignored)

      if (!stillHere()) return false
      if (
        !latest ||
        latest.proposal.id !== proposal.id ||
        latest.specialist.botId !== specialist.botId ||
        latest.proposal.createdAt !== proposal.createdAt ||
        latest.proposal.role !== proposal.role
      )
        return false
      await answerProposal(
        teamId,
        proposal.id,
        choice === 'switch' ? 'draft' : choice === 'consult',
      )
      void queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) })

      return true
    }

    offer = (
      <SpecialistReview
        key={JSON.stringify([
          proposal.id,
          specialist.botId,
          proposal.role,
          proposal.createdAt,
        ])}
        stillEnrolled={stillEnrolled}
        offer={{
          name: specialist.name,
          note: specialist.summary,
          request: proposal.role,
          canConsult: true,
          answer,
        }}
        onSwitch={(text) => continueWith(specialist.botId, text)}
        onDone={(choice) => {
          dismiss(proposal.id)
          if (choice === 'consult') setConsulted(revision)
        }}
      />
    )
  }

  return (
    <>
      {origin && onOpen && (
        <Button
          size="sm"
          variant="secondary"
          className="my-3 h-auto max-w-full self-start whitespace-normal [overflow-wrap:anywhere]"
          onClick={() => {
            rememberOrigin(teamId, userId, self)
            onOpen(origin.sessionId)
          }}
        >
          <CornerUpLeft aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
          {t('Back to {name}', { name: origin.name })}
        </Button>
      )}
      {consulted && consulted === revision && (
        <p role="status" className="my-3 text-xs text-secondary">
          {t('The answer returns to this conversation.')}
        </p>
      )}
      {offer}
    </>
  )
}
