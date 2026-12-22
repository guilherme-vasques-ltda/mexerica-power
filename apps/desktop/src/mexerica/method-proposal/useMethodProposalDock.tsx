import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'
import { memoryTabTarget } from '../memory-center/settings-route'
import { requestSettingsSection } from '../settings-link/openSettings'

import { MethodProposalLine } from './MethodProposalLine'

import type { MethodProposal } from '../../../shared/mexerica/method-proposal'
import type { ProposalPhase } from './MethodProposalLine'
import type { ReactNode } from 'react'

const POLL_MS = 5_000

export type ProposalScope = {
  teamId?: string
  /** The conversation on screen. */
  sessionId: string
  /** The person's own conversation, stored on the server and in front of them. */
  enabled: boolean
  /** The Bot is answering, so a proposal may arrive. */
  active: boolean
}
type Answered = { scope: string; proposal: MethodProposal; phase: ProposalPhase }

const changed = (error: unknown) =>
  ['conflict', 'not_found'].includes(parseAtlasError(error).code ?? '')

/**
 * The question above the message box, or null when there is none, so the box keeps its usual
 * layout. It never touches the answer in progress: reading and answering are their own requests.
 */
export function useMethodProposalDock({
  teamId = '',
  sessionId,
  enabled,
  active,
}: ProposalScope): ReactNode {
  const userId = useCurrentUser()?.id ?? ''
  const client = useQueryClient()
  const on = enabled && Boolean(teamId && userId && sessionId)
  const key = ['user', userId, 'team', teamId, 'method-proposal', sessionId] as const
  const scope = key.join('\n')
  const [answered, setAnswered] = useState<Answered | null>(null)
  const query = useQuery({
    queryKey: key,
    queryFn: () => window.api.methodProposals(teamId, { kind: 'open', sessionId }),
    enabled: on,
    refetchInterval: ({ state }) => (active && state.data !== null ? POLL_MS : false),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: ({ state }) => state.data !== null,
    retry: false,
    gcTime: 0,
  })
  const { refetch } = query
  const wasActive = useRef(active)
  const supported = query.data !== null

  // The last word of an answer may be the proposal: look once more when it ends.
  useEffect(() => {
    if (wasActive.current && !active && on && supported) void refetch()
    wasActive.current = active
  }, [active, on, refetch, supported])

  const { mutate } = useMutation({
    mutationFn: ({ proposal, accept }: { proposal: MethodProposal; accept: boolean }) =>
      window.api.methodProposals(teamId, {
        kind: 'answer',
        id: proposal.id,
        revision: proposal.revision,
        accept,
      }),
    networkMode: 'always',
    retry: false,
    onMutate: ({ proposal, accept }) => {
      setAnswered({ scope, proposal, phase: accept ? 'remembering' : 'dismissing' })
    },
    onSuccess: (_result, { proposal, accept }) => {
      client.setQueryData(key, { proposal: null })
      setAnswered(accept ? { scope, proposal, phase: 'remembered' } : null)
    },
    onError: (error, { proposal, accept }) => {
      if (accept && !changed(error)) {
        setAnswered({ scope, proposal, phase: 'failed' })

        return
      }
      setAnswered(null)
      toast.error(
        changed(error)
          ? t('This suggestion changed. Check it again.')
          : t('Could not answer the proposal'),
      )
      void client.invalidateQueries({ queryKey: key })
    },
  })

  const own = on && answered?.scope === scope ? answered : null
  const open = on ? query.data?.proposal : null
  const busy = own?.phase === 'remembering' || own?.phase === 'dismissing'
  // An answer in flight keeps the text the person chose; after it, the server's text wins.
  const proposal = busy ? own.proposal : (open ?? own?.proposal)
  const same = own?.proposal.id === proposal?.id && own?.proposal.revision === proposal?.revision
  const phase = own && same ? own.phase : 'asking'
  const asking = open && phase === 'asking' ? open.id : ''
  const revision = open?.revision ?? 0

  useEffect(() => {
    if (asking)
      announce(
        revision > 1
          ? t('The Bot changed this suggestion. Check the rules before you answer.')
          : t('Keep this way of working?'),
      )
  }, [asking, revision])

  if (!proposal) return null

  return (
    <MethodProposalLine
      key={proposal.id}
      proposal={proposal}
      phase={phase}
      onAnswer={(accept) => mutate({ proposal, accept })}
      onOpen={() => {
        setAnswered(null)
        requestSettingsSection(memoryTabTarget('methods'))
      }}
      onClose={() => setAnswered(null)}
    />
  )
}
