// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useContext, useLayoutEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { answerProposal, readTower } from '../berga/client'
import { bergaKeys, towerQuery } from '../berga/queries'

import { ignoreOffer, ignoredOffers, specialistChoice } from './choice'

import { SpecialistDraft } from './draft-context'
import { enrolledSpecialistPilot, useSpecialistPilot } from './preference'

type Props = { teamId: string; userId: string; sessionId: string; agentId?: string }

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
  openDraft,
  enrollment,
}: Props & {
  enrollment: string
  openDraft: NonNullable<React.ContextType<typeof SpecialistDraft>>
}) {
  const tower = useInfiniteQuery({ ...towerQuery(teamId, userId), retry: false }, queryClient)
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(() => ignoredOffers(teamId, userId))
  const page = tower.data?.pages[0]
  const scope = { sessionId, agentId }
  const entry = page && specialistChoice(page, scope, ignored)

  if (tower.isError || !entry) return null

  return (
    <Review
      key={JSON.stringify([
        entry.proposal.id,
        entry.specialist.botId,
        entry.proposal.role,
        entry.proposal.createdAt,
      ])}
      {...{ teamId, userId, sessionId, agentId, entry, openDraft, enrollment, ignored, setIgnored }}
    />
  )
}

function Review({
  teamId,
  userId,
  sessionId,
  agentId,
  entry,
  openDraft,
  enrollment,
  ignored,
  setIgnored,
}: Props & {
  enrollment: string
  entry: NonNullable<ReturnType<typeof specialistChoice>>
  openDraft: NonNullable<React.ContextType<typeof SpecialistDraft>>
  ignored: ReadonlySet<string>
  setIgnored: (value: ReadonlySet<string>) => void
}) {
  const scope = { sessionId, agentId }
  const [mode, review] = useState<'consult' | 'switch'>()
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const active = useRef(false)
  const busy = useRef(false)

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])
  const { proposal, specialist } = entry
  const refresh = () => queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) })
  const close = () => {
    if (busy.current) return
    review(undefined)
    setDraft('')
  }
  const ignore = () => {
    ignoreOffer(teamId, userId, proposal.id)
    setIgnored(ignoredOffers(teamId, userId))
    review(undefined)
    setDraft('')
  }
  const shouldReview = mode !== undefined
  const stillHere = () => active.current && enrolledSpecialistPilot(teamId, userId) === enrollment
  const complete = async (choice: 'stay' | 'consult' | 'switch') => {
    const text = draft.trim()

    if (!stillHere() || busy.current || (choice === 'switch' && !text)) return
    setPending(true)
    busy.current = true
    try {
      const latest = specialistChoice(await readTower(teamId), scope, ignored)

      if (!stillHere()) return
      if (
        !latest ||
        latest.proposal.id !== proposal.id ||
        latest.specialist.botId !== specialist.botId ||
        latest.proposal.createdAt !== proposal.createdAt ||
        latest.proposal.role !== proposal.role
      ) {
        toast.error(t('This suggestion is no longer available.'))
        ignore()

        return
      }
      await answerProposal(
        teamId,
        proposal.id,
        choice === 'switch' ? 'draft' : choice === 'consult',
      )
      void refresh()
      if (!stillHere()) return
      if (choice === 'switch') {
        // Only the person's reviewed, plain text enters the destination composer.
        openDraft(latest.specialist.botId, teamId, text)
      }
      ignore()
    } catch (error) {
      if (stillHere())
        toast.apiError(t('Could not use this suggestion'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      busy.current = false
      if (active.current) setPending(false)
    }
  }

  return (
    <aside className="my-3 flex flex-col gap-2 rounded-lg border-s-2 border-line-brand bg-surface-muted p-3">
      <p className="text-sm font-medium text-main">
        {t('Pass to {name}', { name: specialist.name })}
      </p>
      {specialist.summary && (
        <p className="text-xs text-secondary" dir="auto">
          {specialist.summary}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => void complete('stay')}>
          {t('Continue here')}
        </Button>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => review('consult')}>
          {t('Consult and return')}
        </Button>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => review('switch')}>
          {t('Continue with {name}', { name: specialist.name })}
        </Button>
      </div>
      <Modal
        open={shouldReview}
        onClose={close}
        closeOnBackdrop={false}
        title={t('Pass to {name}', { name: specialist.name })}
      >
        <div className="flex flex-col gap-3 p-4">
          {mode === 'consult' ? (
            <blockquote
              dir="auto"
              className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3 text-sm text-main"
            >
              {proposal.role}
            </blockquote>
          ) : (
            <div className="space-y-2">
              <blockquote
                className="max-h-28 overflow-auto whitespace-pre-wrap break-words text-xs text-secondary"
                dir="auto"
              >
                {proposal.role}
              </blockquote>
              <Button
                size="xs"
                variant="secondary"
                disabled={pending || !!draft || proposal.role.length > 2000}
                onClick={() => setDraft(proposal.role)}
              >
                {t('Add to draft')}
              </Button>
              <label className="flex flex-col gap-1 text-sm text-main">
                {t('What should the other Agent know?')}
                <textarea
                  dir="auto"
                  rows={5}
                  maxLength={2000}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  disabled={pending}
                  className="resize-y rounded-lg border border-line-control bg-surface-sunken p-2 focus:ring-1 focus:ring-line-focus"
                />
                <span className="text-xs text-secondary">
                  {t('Only this text is added to your draft. You decide when to send it.')}
                </span>
              </label>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={close}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={pending || (mode === 'switch' && !draft.trim())}
              onClick={() => void complete(mode === 'consult' ? 'consult' : 'switch')}
            >
              {mode === 'consult' ? t('Consult and return') : t('Open with draft')}
            </Button>
          </div>
        </div>
      </Modal>
    </aside>
  )
}
