// "I used a saved answer": the question, who kept it, when and where, and the two ways out.
import { Collapsible } from '@base-ui/react/collapsible'
import { Bookmark } from 'lucide-react'
import { useContext, useState } from 'react'

import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useTeamMembers } from '../../lib/bindingAccess'
import { useOpenedConversation } from '../../lib/openedConversation'
import { queryClient } from '../../lib/query/client'
import { useServerProject } from '../projects/queries'
import { conversationProjectId } from '../projects/sidebar'

import { ChangeAnswerDialog } from './ChangeAnswerDialog'
import { keptBy, placeLabel } from './places'
import { savedAnswerListQuery, useSavedAnswersOffered } from './queries'
import { answerText } from './value'

import type { SavedAnswer, UsedSavedAnswer } from '../../../shared/mexerica/saved-answers'
import type { Here } from './ChangeAnswerDialog'

export function SavedAnswerLine({ used }: { used: UsedSavedAnswer }) {
  const conversation = useContext(CardConversationContext)
  const send = useContext(ConnectCardContext)?.send
  const teamId = conversation?.teamId ?? ''
  const userId = useCurrentUser()?.id ?? ''
  const offered = useSavedAnswersOffered(teamId).data === true
  const { project } = useServerProject(teamId, used.projectId ?? '')
  const [asked, setAsked] = useState(false)
  const [editing, setEditing] = useState<SavedAnswer | null>(null)
  const [said, setSaid] = useState<string>()
  const [reading, setReading] = useState(false)
  const opened = useOpenedConversation(conversation?.sessionId ?? '')
  const here: Here = {
    // The server keeps an answer for an Agent only when the conversation is one.
    ...(opened && opened.kind !== 'channel' && opened.avatar !== undefined
      ? { agent: { sessionId: opened.sessionId, name: opened.title } }
      : {}),
    projectId: opened && conversationProjectId(opened),
  }
  const place = placeLabel(used.scope, { agent: used.agentName, project: project?.name })

  const members = useTeamMembers(teamId)
  // The stored copy keeps ids alone: a name is the team's, and goes when its account does.
  const named = ({ userId: id }: { userId: string }) => {
    const name = members.find((member) => member.id === id)?.name

    return { userId: id, ...(name ? { name } : {}) }
  }
  const people = {
    createdAt: used.createdAt,
    keptBy: named(used.keptBy),
    ...(used.editedBy ? { editedBy: named(used.editedBy) } : {}),
  }

  const askAgain = () => {
    setAsked(true)
    void Promise.resolve(
      send?.(
        t('Ask me this time instead of using the saved answer: “{question}”', {
          question: used.question,
        }),
      ),
    ).then((ok) => ok === false && setAsked(false))
  }
  // Read now: it may have been changed or deleted since the Agent used it.
  const change = async () => {
    setReading(true)
    setSaid(undefined)
    try {
      const list = await queryClient.query({
        ...savedAnswerListQuery(teamId, userId),
        staleTime: 0,
      })
      const row = list.items.find((item) => item.id === used.id)

      if (!row) setSaid(t('This answer was deleted. The Agent will ask again.'))
      else if (!row.canManage) setSaid(t('Read only|saved answer'))
      else if (list.paused)
        setSaid(t('Memory is paused, so saved answers aren’t used. You can still delete them.'))
      else setEditing(row)
    } catch (error) {
      toast.apiError(t('Could not load saved answers.'), error, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setReading(false)
    }
  }

  return (
    <Collapsible.Root className="rounded-[10px] bg-surface-sunken px-3 py-2.5 text-[13px] text-main">
      <Collapsible.Trigger className="flex w-full min-w-0 items-start gap-2 text-start">
        <Bookmark aria-hidden className="mt-0.5 size-3.5 shrink-0 text-action-primary" />
        <span className="min-w-0 flex-1 break-words">
          {t('I used a saved answer:')}{' '}
          <b dir="auto" className="font-semibold">
            {answerText(used.answer)}
          </b>
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <div className="pt-2 ps-[22px] text-[12.5px] text-secondary">
          <p dir="auto" className="break-words">
            {t('Question: {question}', { question: used.question })}
          </p>
          {used.body && (
            <p dir="auto" className="whitespace-pre-wrap break-words">
              {t('Details: {details}', { details: used.body })}
            </p>
          )}
          <p className="break-words">
            {t('{kept}. Where it applies: {place}.', { kept: keptBy(people, userId), place })}
          </p>
          {offered && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {send && (
                <Button size="sm" variant="secondary" disabled={asked} onClick={askAgain}>
                  {t('Ask me this time')}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={reading} onClick={() => void change()}>
                {t('Change answer')}
              </Button>
            </div>
          )}
          {said && (
            <p role="status" className="mt-2">
              {said}
            </p>
          )}
        </div>
      </Collapsible.Panel>
      {editing && (
        <ChangeAnswerDialog
          teamId={teamId}
          row={editing}
          here={here}
          onClose={() => setEditing(null)}
        />
      )}
    </Collapsible.Root>
  )
}
