// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { CalendarClock } from 'lucide-react'
import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { GroupQuestion } from '../../../shared/mexerica/group-questions'
import type { ChannelAgent } from '../../api/channel-face'

function statusOf(question: GroupQuestion) {
  if (question.status === 'delivered') return t('Sent')
  if (question.status === 'cancelled') return t('Cancelled')
  if (question.reason === 'agent_paused') return t('The agent was paused in this group.')
  if (question.reason === 'agent_changed' || question.reason === 'group_changed')
    return t('Access to the group or agent changed.')
  if (question.reason === 'expired') return t('The scheduled time was missed.')
  if (question.status === 'failed') return t('Failed')

  return t('Scheduled')
}

type Props = {
  teamId: string
  groupId: string
  userId: string
  title: string
  agents: ChannelAgent[]
}

export function GroupQuestionsButton({ teamId, groupId, userId, title, agents }: Props) {
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [agent, setAgent] = useState('')
  const [due, setDue] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const key = queryKeys.groupQuestions(teamId, groupId, userId)
  const questions = useQuery(
    {
      queryKey: key,
      queryFn: () => window.api.agentReadGroupQuestions(teamId, groupId),
      enabled: typeof window.api.agentReadGroupQuestions === 'function',
      refetchInterval: open ? 15_000 : false,
    },
    queryClient,
  )
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const members = agents.filter((choice) => !choice.externalLinkId && !choice.inactiveGuest)
  const eligible = members.filter((choice) => !choice.groupPause?.paused)
  const canSchedule =
    questions.data?.enabled && eligible.some((choice) => choice.sessionId === agent)
  const label = (id: string) => {
    const picked = members.find((choice) => choice.sessionId === id)

    if (!picked) return t('Agent')
    if (members.filter((choice) => choice.title === picked.title).length === 1) return picked.title

    const matches = eligible.filter(
      (choice) => choice.title === picked.title && choice.ownerName === picked.ownerName,
    )
    const detail = [
      picked.ownerName,
      matches.length > 1 ? String(matches.indexOf(picked) + 1) : undefined,
    ]
      .filter(Boolean)
      .join(' · ')

    return picked.title + ' · ' + detail
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const failed = (error: unknown) =>
    toast.apiError(t('Could not save'), error, {
      fallback: t('Check your connection and try again.'),
    })
  const save = useMutation(
    {
      mutationFn: () =>
        window.api.agentSaveGroupQuestion(teamId, groupId, {
          agentId: agent,
          text,
          dueAt: due,
          timeZone: zone,
          requestId,
        }),
      onSuccess: () => {
        setText('')
        setDue('')
        setRequestId(crypto.randomUUID())
      },
      onError: failed,
      onSettled: refresh,
    },
    queryClient,
  )
  const cancel = useMutation(
    {
      mutationFn: (id: string) => window.api.agentStopGroupQuestion(teamId, groupId, id),
      onError: failed,
      onSettled: refresh,
    },
    queryClient,
  )
  const busy = save.isPending || cancel.isPending

  if (!open && !questions.data?.enabled && !questions.data?.questions.length) return null

  return (
    <>
      <Button variant="ghost" size="xs" onClick={() => setOpen(true)}>
        <CalendarClock className="size-3.5 text-accent" aria-hidden />
        {t('Scheduled questions')}
      </Button>
      <Modal
        open={open}
        title={t('Scheduled questions')}
        description={title}
        onClose={() => {
          if (!busy) setOpen(false)
        }}
      >
        <div className="space-y-3">
          {questions.data?.enabled && eligible.length > 0 && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                if (canSchedule && text.trim() && due && !busy) save.mutate()
              }}
            >
              <label htmlFor={fieldId} className="block text-sm">
                {t('Agent')}
              </label>
              <AppSelect
                id={fieldId}
                value={agent}
                disabled={busy}
                onValueChange={(value) => {
                  setAgent(value)
                  setRequestId(crypto.randomUUID())
                }}
                options={[
                  { label: t('Choose a Bot'), value: '' },
                  ...eligible.map((choice) => ({
                    label: label(choice.sessionId),
                    value: choice.sessionId,
                  })),
                ]}
              />
              <label className="block text-sm">
                {t('Question')}
                <textarea
                  className={fieldClass + ' block py-1.5'}
                  value={text}
                  maxLength={2000}
                  rows={3}
                  required
                  disabled={busy}
                  onChange={(event) => {
                    setText(event.target.value)
                    setRequestId(crypto.randomUUID())
                  }}
                />
              </label>
              <label className="block text-sm">
                {t('Date and time')} · {zone}
                <InputGroup>
                  <InputGroupInput
                    type="datetime-local"
                    value={due}
                    required
                    disabled={busy}
                    onChange={(event) => {
                      setDue(event.target.value)
                      setRequestId(crypto.randomUUID())
                    }}
                  />
                </InputGroup>
              </label>
              <Button
                size="sm"
                type="submit"
                disabled={!canSchedule || !text.trim() || !due || busy}
              >
                {t('Schedule question')}
              </Button>
            </form>
          )}
          {questions.isError ? (
            <Button variant="secondary" size="sm" onClick={() => void questions.refetch()}>
              {t('Try again')}
            </Button>
          ) : questions.data?.questions.length ? (
            <ul className="space-y-2">
              {questions.data.questions.map((row) => (
                <li key={row.id} className="space-y-1 rounded-md border border-line-control p-2">
                  <p className="whitespace-pre-wrap break-words text-sm text-main">{row.text}</p>
                  <p className="text-xs text-secondary">
                    {label(row.agentId)} ·{' '}
                    {new Date(row.dueAt).toLocaleString(undefined, {
                      timeZone: row.timeZone,
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}{' '}
                    · {row.timeZone} · {statusOf(row)}
                  </p>
                  {row.canCancel && (
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={busy}
                      onClick={() => cancel.mutate(row.id)}
                    >
                      {t('Cancel')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-secondary">
              {questions.isPending ? t('Loading…') : t('No scheduled questions')}
            </p>
          )}
        </div>
      </Modal>
    </>
  )
}
