// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Brain } from 'lucide-react'
import { createContext, useContext, useMemo, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { openMemory } from './openMemory'
import { useCenterRead } from './queries'

import type { CenterResult } from './contract'
import type { Owner } from './queries'
import type { Message, Tab } from '../../components/agent/panel/model'
import type { ReactNode } from 'react'

type Task = Owner & { sessionId: string }
const EligibleTask = createContext<Task | undefined>(undefined)

function ReadEligibility({ task, children }: { task: Task; children: ReactNode }) {
  const { data } = useCenterRead(task, { op: 'personalMessageTask', sessionId: task.sessionId })

  return (
    <EligibleTask.Provider value={data?.eligible ? task : undefined}>
      {children}
    </EligibleTask.Provider>
  )
}

export function PersonalMemoryScope({
  teamId,
  tab,
  children,
}: {
  teamId: string | undefined
  tab: Tab
  children: ReactNode
}) {
  const userId = useCurrentUser()?.id
  const sessionId = tab.sessionId
  const task = useMemo(
    () => (userId && teamId && sessionId ? { userId, teamId, sessionId } : undefined),
    [userId, teamId, sessionId],
  )

  if (
    !task ||
    tab.readOnly ||
    tab.foreign ||
    tab.unsaved ||
    tab.archived ||
    tab.isBot ||
    tab.berga ||
    tab.botTopicOf ||
    tab.slackThread
  )
    return <EligibleTask.Provider value={undefined}>{children}</EligibleTask.Provider>

  return <ReadEligibility task={task}>{children}</ReadEligibility>
}

export function SavePersonalMessage({ message }: { message: Message }) {
  const task = useContext(EligibleTask)
  const author = message.metadata
  const part = message.parts[0]

  if (
    !task ||
    message.role !== 'user' ||
    message.turnKind ||
    message.turnOrigin ||
    author?.source !== 'nuphos' ||
    author.sender.type !== 'user' ||
    author.sender.id !== task.userId ||
    author.sender.onBehalfOf ||
    author.sender.removed ||
    author.unattested ||
    author.cliTokenId ||
    author.botTopicRelay ||
    author.channelPost ||
    author.sourceSessionId ||
    author.requestId ||
    author.replyTo ||
    message.parts.length !== 1 ||
    part?.type !== 'text' ||
    !part.text.trim() ||
    part.text.trim().length > 2000 ||
    /^[\t ]*(?:>|\x60{3}|~{3})/mu.test(part.text) ||
    part.text.trimStart().startsWith('/')
  )
    return null

  return (
    <SaveDialog
      key={JSON.stringify([task.userId, task.teamId, task.sessionId, message.id])}
      task={task}
      messageId={message.id}
    />
  )
}

type Draft = CenterResult<{ op: 'personalMessageDraft'; sessionId: string; messageId: string }>

function SaveDialog({ task: { teamId, sessionId }, messageId }: { task: Task; messageId: string }) {
  const label = t('Save to personal memory')
  const [draft, setDraft] = useState<Draft>()
  const client = useQueryClient()
  const report = (error: unknown) =>
    toast.apiError(t('Memory unavailable'), error, {
      fallback: t('Check your connection and try again.'),
    })
  const prepare = useMutation({
    mutationFn: () =>
      window.api.memoryCenter(teamId, { op: 'personalMessageDraft', sessionId, messageId }),
    networkMode: 'always',
    retry: false,
  })
  const save = useMutation({
    mutationFn: (data: Draft) =>
      window.api.memoryCenter(teamId, {
        op: 'rememberPersonalMessage',
        sessionId,
        messageId,
        ...data,
      }),
    networkMode: 'always',
    retry: false,
  })
  const text = draft?.text.trim()

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-7 text-tertiary"
        title={label}
        aria-label={label}
        aria-busy={prepare.isPending}
        disabled={prepare.isPending}
        onClick={() => prepare.mutate(undefined, { onSuccess: setDraft, onError: report })}
      >
        <Brain className="size-3.5" aria-hidden />
      </Button>
      {draft && (
        <Modal
          open
          title={label}
          description={t('Review a lasting fact. It stays private to you in this team.')}
          closeOnBackdrop={false}
          onClose={save.isPending ? undefined : () => setDraft(undefined)}
        >
          <div className="space-y-3 px-5 pb-5">
            <textarea
              rows={5}
              className={`${fieldClass} resize-y p-3`}
              value={draft.text}
              aria-label={t('Personal memory')}
              disabled={save.isPending}
              onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs tabular-nums text-secondary">
                {text?.length ?? 0} / 2000
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={save.isPending}
                  onClick={() => setDraft(undefined)}
                >
                  {t('Cancel')}
                </Button>
                <Button
                  size="sm"
                  disabled={save.isPending || !text || text.length > 2000}
                  onClick={() => {
                    if (!text) return
                    save.mutate(
                      { ...draft, text },
                      {
                        onSuccess: ({ memoryId }) => {
                          void client.invalidateQueries({
                            queryKey: queryKeys.memoryScope(teamId, 'personal'),
                          })
                          setDraft(undefined)
                          openMemory({ id: memoryId, scope: 'personal' })
                        },
                        onError: report,
                      },
                    )
                  }}
                >
                  {t('Save')}
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
