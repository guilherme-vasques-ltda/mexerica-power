import { CircleCheck } from 'lucide-react'
import { useRef, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { pickedBots } from '../../../shared/mexerica/bot-access'
import { canReadProject, todoistAccountLabel, todoistOffered } from './access'
import { todoistErrorText } from './copy'
import { checkDraftDestination } from './draft-destination'
import { TodoistDraftSetup } from './TodoistDraftSetup'
import {
  currentAccess,
  currentReaderAccount,
  useStartTodoist,
  useTodoist,
  useTodoistProjects,
  useTodoistReturn,
} from './use-todoist'

import type { TodoistError } from '../../../shared/mexerica/todoist'
import type { TodoistDraftDestination } from './draft-destination'

type Props = {
  scope: TodoistDraftDestination
  initialAccountKey?: string
  onClose: () => void
  onApply: (text: string) => boolean
  draftCurrent: () => boolean
}

export function TodoistDraftPanel({
  scope,
  initialAccountKey,
  onClose,
  onApply,
  draftCurrent,
}: Props) {
  const { teamId, botId, botName } = scope
  const panel = useRef<HTMLDivElement>(null)
  const pending = useRef(false)
  const awaitingConsent = useRef(false)
  const [checking, setChecking] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [accountKey, setAccountKey] = useState(initialAccountKey)
  const state = useTodoist(teamId)
  const account = state.data?.bots
  const start = useStartTodoist(teamId)
  const ready = todoistOffered(state.data) && Boolean(state.data?.draftAccess)
  const changed = Boolean(accountKey && (!account || account.accountKey !== accountKey))
  const projects = useTodoistProjects(
    teamId,
    'bots',
    ready && !changed && account?.status === 'active',
  )

  const signInReturned = useStableCallback((error?: TodoistError) => {
    if (!awaitingConsent.current) return
    awaitingConsent.current = false
    setWaiting(false)
    if (error) toast.error(t('Could not connect Todoist'), todoistErrorText(error))
  })

  useTodoistReturn(teamId, false, signInReturned)
  if (!accountKey && account?.accountKey) setAccountKey(account.accountKey)

  function unavailable() {
    toast.error(t('That Project or Bot is no longer available. Check again and choose another.'))
  }

  async function useProject(projectId: string) {
    if (!account || !accountKey || pending.current || !/^[A-Za-z0-9_-]{1,64}$/u.test(projectId)) return
    pending.current = true
    setChecking(true)
    const node = panel.current

    try {
      const current = await currentAccess(teamId, true)
      const granted = (latest: typeof account | null) =>
        latest?.accountKey === accountKey &&
        latest.email === account.email &&
        canReadProject(latest, botId, projectId)
      const exists = current?.projects.some((row) => row.id === projectId)

      if (!node?.isConnected) return
      if (
        !current ||
        !exists ||
        !granted(current.account) ||
        !(await checkDraftDestination(scope))
      ) {
        if (node.isConnected) unavailable()

        return
      }

      const latest = await currentReaderAccount(teamId, true)

      if (!node.isConnected) return
      if (!granted(latest)) unavailable()
      else if (
        !draftCurrent() ||
        !onApply(t('Todoist project [{projectId}]', { projectId }))
      ) {
        toast.error(t('Your draft or access changed. Choose Todoist again.'))
        onClose()
      }
    } catch (error) {
      if (node?.isConnected)
        toast.apiError(t('Could not check Todoist access'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      pending.current = false
      if (node?.isConnected) setChecking(false)
    }
  }

  async function signIn() {
    if (pending.current || start.isPending) return
    pending.current = true
    setChecking(true)
    const node = panel.current

    try {
      const [destination, latest] = await Promise.all([
        checkDraftDestination(scope),
        state.refetch(),
      ])

      if (!node?.isConnected) return
      if (
        !draftCurrent() ||
        !destination ||
        latest.isError ||
        !latest.data?.draftAccess ||
        Boolean(latest.data.bots) !== Boolean(account) ||
        latest.data.bots?.accountKey !== accountKey
      ) {
        unavailable()

        return
      }
      awaitingConsent.current = true
      setWaiting(true)
      start.mutate(
        { purpose: 'bots', ...(!account && { bots: pickedBots([]) }) },
        { onError: () => signInReturned() },
      )
    } catch (error) {
      if (node?.isConnected)
        toast.apiError(t('Could not start the sign-in'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      pending.current = false
      if (node?.isConnected) setChecking(false)
    }
  }

  return (
    <Modal
      open
      title={t('Todoist in this conversation')}
      description={t('Your draft stays open. You decide when to send it.')}
      onClose={onClose}
      closeOnBackdrop={false}
      width={520}
    >
      <div className="space-y-4 px-5 pb-5 text-[13px] text-main" ref={panel}>
        <div className="space-y-1">
          <p className="font-medium">
            {t('Bot')} · <bdi>{botName}</bdi>
          </p>
          {account && (
            <p className="flex items-center gap-2 break-words text-secondary">
              {account.status === 'active' && (
                <CircleCheck
                  size={14}
                  className="shrink-0 text-primary"
                  aria-label={t('Connected')}
                />
              )}
              <bdi>{todoistAccountLabel(account)}</bdi>
            </p>
          )}
        </div>
        {state.isLoading ? (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        ) : state.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-secondary" role="status">
            {t('Could not check Todoist access')}
            <Button variant="secondary" size="sm" onClick={() => void state.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : !ready ? (
          <p role="status" className="text-secondary">
            {t('Not available on this server yet')}
          </p>
        ) : changed ? (
          <p role="status" className="text-secondary">
            {t('Your draft or access changed. Choose Todoist again.')}
          </p>
        ) : account?.status !== 'active' ? (
          <>
            <p className="text-secondary">
              {waiting
                ? t('Finish signing in to Todoist in your browser, then return here.')
                : t('Sign in to Todoist, then choose the project and what this Agent can do.')}
            </p>
            <Button disabled={checking || start.isPending} onClick={() => void signIn()}>
              {account || waiting ? t('Sign in again') : t('Connect account')}
            </Button>
          </>
        ) : projects.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-secondary" role="status">
            {t('Could not load the projects.')}
            <Button variant="secondary" size="sm" onClick={() => void projects.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : !projects.isSuccess ? (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        ) : !projects.data.length ? (
          <p role="status" className="text-secondary">
            {t('No projects found')}
          </p>
        ) : (
          <TodoistDraftSetup
            key={account.accountKey}
            scope={scope}
            account={account}
            projects={projects.data}
            busy={checking || state.isFetching || projects.isFetching}
            onUse={useProject}
            draftCurrent={draftCurrent}
          />
        )}
        <p className="text-[12.5px] text-secondary">
          {t(
            'Closing keeps any connection and access you approved. Manage them in Connectors → Todoist.',
          )}
        </p>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t('Back to draft')}
        </Button>
      </div>
    </Modal>
  )
}
