import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { computerZone, ruleEffect, ruleSubject } from './brief-model'
import { BergaError } from './client'
import {
  answerBrief,
  confirmNoticeReply,
  dismissBrief,
  openedBrief,
  replyToNotice,
  saveBriefPreferences,
  undoBriefRule,
} from './client-brief'
import { bergaKeys, briefQuery } from './queries'

import type { BriefChange, BriefScope } from './brief-model'
import type { Brief } from './contract'
import type { UseMutationOptions } from '@tanstack/react-query'

/** The person's notices and their writes; the first read sends this computer's time zone once. */
export function useBrief({ teamId, userId }: BriefScope, syncZone = false) {
  const brief = useQuery(briefQuery(teamId, userId), queryClient)
  const key = bergaKeys.brief(teamId, userId)
  // Only the summary speaks of kept notices, and only a server that learns takes the list.
  const told = (id: string) =>
    id.startsWith('digest.') && brief.data?.learned
      ? brief.data.later.map((item) => item.id)
      : undefined
  const change: UseMutationOptions<Brief, Error, BriefChange> = {
    mutationFn: (change: BriefChange) => {
      if (change.kind === 'dismiss') return dismissBrief(teamId, change.id, told(change.id))
      if (change.kind === 'opened') return openedBrief(teamId, change.id, told(change.id))
      if (change.kind === 'answer') return answerBrief(teamId, change.id, change.answer)
      if (change.kind === 'noticeReply')
        return replyToNotice(teamId, change.id, change.revision, change.text)
      if (change.kind === 'confirmNoticeReply')
        return confirmNoticeReply(teamId, change.id, change.token, change.accept)
      if (change.kind === 'undoRule') return undoBriefRule(teamId, change.id)
      if (change.kind === 'zone') return saveBriefPreferences(teamId, { timeZone: change.timeZone })

      return saveBriefPreferences(teamId, change.prefs)
    },
    onSuccess: (next: Brief) => {
      const { noticeReply, ...data } = next

      queryClient.setQueryData(key, data)
      if (noticeReply?.status === 'postponed') toast.success(t('Notice set aside'))
      const rule = next.learned?.find(({ id }) => id === next.ruleCreated)

      if (rule)
        toast.success(
          t('Berga learned from your answers'),
          `${ruleSubject(rule)}: ${ruleEffect(rule)}`,
          {
            action: {
              label: t('Undo'),
              onClick: () => write.mutate({ kind: 'undoRule', id: rule.id }),
            },
          },
        )
    },
    onError: (error, change) => {
      // The notice or the rule already left, here or on another device: show what is there now.
      if (
        (change.kind === 'answer' ||
          change.kind === 'undoRule' ||
          change.kind === 'noticeReply' ||
          change.kind === 'confirmNoticeReply') &&
        error instanceof BergaError &&
        error.status === 404
      ) {
        void queryClient.invalidateQueries({ queryKey: key })
        if (change.kind === 'noticeReply' || change.kind === 'confirmNoticeReply')
          toast.info(t('Could not save the change. Try again.'))

        return
      }
      if (error instanceof BergaError && error.code === 'berga_rules_full') {
        toast.info(t('You reached the limit of rules. Undo one in What Berga learned.'))

        return
      }
      // Nobody pressed anything for these two.
      if (change.kind !== 'opened' && change.kind !== 'zone')
        toast.apiError(
          t('Could not save'),
          error,
          change.kind === 'noticeReply' || change.kind === 'confirmNoticeReply'
            ? { fallback: t('Check your connection and try again.') }
            : undefined,
        )
    },
  }
  const write = useMutation(change, queryClient)
  // Nobody waits for these two: without a connection they go when it returns.
  const note = useMutation({ ...change, networkMode: 'online' }, queryClient)
  const zoneSent = useRef(false)
  const { mutate } = note

  useEffect(() => {
    const data = brief.data
    const zone = computerZone()

    if (!syncZone || !data || data.preferencesSaved || zoneSent.current || !zone) return
    zoneSent.current = true
    if (zone !== data.preferences.timeZone) mutate({ kind: 'zone', timeZone: zone })
  }, [brief.data, mutate, syncZone])

  return { brief, write, note }
}
