import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { noticeEnd } from '../../../shared/mexerica/team-notice'
import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { inputClasses } from '../../views/settings/styles'

import { teamNoticeKey, useTeamNotice } from './useTeamNotice'

import type { TeamNoticeState } from '../../../shared/mexerica/team-notice'
import type { AtlasTeam } from '../../types'

const DAYS = [
  { value: '1', label: t('1 day') },
  { value: '3', label: t('3 days') },
  { value: '7', label: t('7 days') },
  { value: '30', label: t('30 days') },
]
/** Correcting the text of a notice does not change the day it ends. */
const KEEP = 'keep'
const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long' })

/** Settings → General: an administrator writes the notice; the others read the one in force. */
export function TeamNoticeCard({ team }: { team: AtlasTeam }) {
  const { data } = useTeamNotice(team.id)
  const isAdmin = team.role === 'ADMINISTRATOR'

  if (!data || (!isAdmin && !data.notice)) return null

  return (
    <section className="mt-10" aria-label={t('Team notice')}>
      <h2 className="text-[15px] font-semibold text-main">{t('Team notice')}</h2>
      <p className="mt-1 text-[13px] text-tertiary">
        {t('A short message at the top of the app for everyone in the team. Bots do not read it.')}
      </p>
      {isAdmin ? (
        <Editor teamId={team.id} state={data} />
      ) : (
        <>
          <p dir="auto" className="mt-3 text-[13px] text-main [overflow-wrap:anywhere]">
            {data.notice?.text}
          </p>
          <p className="mt-2 text-[12px] text-tertiary">
            {t('Only administrators can change this.')}
          </p>
        </>
      )}
    </section>
  )
}

function Editor({ teamId, state }: { teamId: string; state: TeamNoticeState }) {
  const { notice, maxChars } = state
  const [draft, setDraft] = useState<string | null>(null)
  const [days, setDays] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const period = days ?? (notice ? KEEP : '7')
  const text = draft ?? notice?.text ?? ''

  function refused(title: string, error: unknown) {
    const { code } = parseAtlasError(error)

    if (code === 'team_notice_changed') {
      void queryClient.invalidateQueries({ queryKey: teamNoticeKey(teamId) })
      toast.error(
        title,
        t(
          'Another administrator changed the notice. Check it at the top of the app and try again.',
        ),
      )
    } else if (code === 'secret_not_allowed')
      toast.error(title, t('This looks like a key or password'))
    else toast.apiError(title, error)
  }

  const saved = (next: TeamNoticeState, message: string) => {
    queryClient.setQueryData(teamNoticeKey(teamId), next)
    setDraft(null)
    setDays(null)
    toast.success(message)
  }
  const publish = useMutation(
    {
      mutationFn: () =>
        window.api.mexericaPublishTeamNotice(teamId, {
          text,
          until: notice && period === KEEP ? notice.until : noticeEnd(Number(period)),
          seen: notice?.revision ?? null,
        }),
      onSuccess: (next) => saved(next, t('Notice published')),
      onError: (error) => refused(t('Could not publish the notice'), error),
    },
    queryClient,
  )
  const remove = useMutation(
    {
      mutationFn: (seen: string) => window.api.mexericaRemoveTeamNotice(teamId, seen),
      onSuccess: (next) => {
        saved(next, t('Notice removed'))
        field.current?.focus()
      },
      onError: (error) => refused(t('Could not remove the notice'), error),
    },
    queryClient,
  )
  const busy = publish.isPending || remove.isPending
  const options = notice
    ? [
        {
          value: KEEP,
          label: t('On screen until {date}', { date: day.format(new Date(notice.until)) }),
        },
        ...DAYS,
      ]
    : DAYS

  return (
    <div className="mt-3">
      <textarea
        ref={field}
        aria-label={t('Team notice')}
        dir="auto"
        value={text}
        maxLength={maxChars}
        rows={3}
        onChange={(event) => setDraft(event.target.value)}
        className={`${inputClasses} h-auto resize-y py-2 text-[13px]`}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-tertiary">
          {text.length.toLocaleString(locale)} / {maxChars.toLocaleString(locale)}
        </span>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {notice && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              focusableWhenDisabled
              onClick={() => remove.mutate(notice.revision)}
            >
              {t('Remove notice')}
            </Button>
          )}
          <AppSelect
            size="sm"
            ariaLabel={t('Show for')}
            value={period}
            onValueChange={(next) => setDays(next === KEEP ? null : next)}
            options={options}
            disabled={busy}
          />
          <Button
            size="sm"
            disabled={busy || !text.trim()}
            focusableWhenDisabled={busy}
            onClick={() => publish.mutate()}
          >
            {publish.isPending ? t('Publishing…') : t('Publish')}
          </Button>
        </div>
      </div>
    </div>
  )
}
