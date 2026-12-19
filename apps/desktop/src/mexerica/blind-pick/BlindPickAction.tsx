import { Scale } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { BlindPickCompare } from './BlindPickCompare'
import { BlindPickSetup } from './BlindPickSetup'
import {
  BlindPickError,
  createBlindPick,
  getBlindPick,
  listBlindPicks,
  pickBlindOption,
} from './contract'

import type { TaskOption } from './BlindPickSetup'
import type {
  BlindPickRequest,
  BlindPickView,
  CreateBlindPickPayload,
  PickBlindOptionPayload,
} from './contract'

const sendBlindPick: BlindPickRequest = (scope, op) => window.api.mexericaBlindPick(scope, op)

type Props = {
  teamId: string
  sessionId: string
  onOpenSession?: (sessionId: string) => void
}

async function loadCandidateTasks(teamId: string, currentSessionId: string): Promise<TaskOption[]> {
  try {
    const page = await window.api.agentListConversations(teamId, {
      limit: 50,
      archived: 'exclude',
      sort: 'activity',
    })

    return page.conversations
      .filter(
        (item) =>
          item.sessionId !== currentSessionId &&
          !item.kind &&
          !item.avatar &&
          !item.external &&
          !item.externalBotDirect &&
          !item.externalBotPrivateRoom &&
          !item.archivedAt,
      )
      .map((item) => ({
        sessionId: item.sessionId,
        title: item.title.trim() || item.sessionId,
      }))
  } catch {
    return []
  }
}

export function BlindPickAction({ teamId, sessionId, onOpenSession }: Props) {
  const userId = useCurrentUser()?.id

  if (!userId) return null

  return (
    <BlindPickTrigger
      key={`${userId}:${teamId}:${sessionId}`}
      teamId={teamId}
      userId={userId}
      sessionId={sessionId}
      onOpenSession={onOpenSession}
    />
  )
}

function BlindPickTrigger({
  teamId,
  userId,
  sessionId,
  onOpenSession,
}: Props & { userId: string }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [history, setHistory] = useState<BlindPickView[]>([])
  const [tasks, setTasks] = useState<TaskOption[]>([])
  const [active, setActive] = useState<BlindPickView | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false

    void Promise.all([
      listBlindPicks({ teamId, userId, sourceSessionId: sessionId }, sendBlindPick).catch(() => []),
      loadCandidateTasks(teamId, sessionId),
    ]).then(([picks, options]) => {
      if (cancelled) return
      setHistory(picks)
      setTasks(options)
    })

    return () => {
      cancelled = true
    }
  }, [open, teamId, userId, sessionId])

  const handleCreate = async (input: CreateBlindPickPayload) => {
    setPending(true)
    try {
      const created = await createBlindPick({ teamId, userId }, input, sendBlindPick)

      setActive(created)
      setHistory((prev) => [created, ...prev.filter((item) => item.id !== created.id)])
    } catch (error) {
      toast.apiError(t('Could not start blind comparison'), error)
    } finally {
      setPending(false)
    }
  }

  const handlePick = async (input: PickBlindOptionPayload) => {
    if (!active) return
    setPending(true)
    try {
      const revealed = await pickBlindOption({ teamId, userId }, active.id, input, sendBlindPick)

      setActive(revealed)
      setHistory((prev) => prev.map((item) => (item.id === revealed.id ? revealed : item)))
    } catch (error) {
      if (error instanceof BlindPickError && error.status === 409) {
        toast.error(t('This blind comparison was already decided.'))
        const [refreshed, latest] = await Promise.all([
          getBlindPick({ teamId, userId }, active.id, sendBlindPick).catch(() => null),
          listBlindPicks({ teamId, userId, sourceSessionId: sessionId }, sendBlindPick).catch(
            () => [],
          ),
        ])

        setHistory(latest)
        setActive(refreshed)
      } else {
        toast.apiError(t('Could not save blind comparison choice'), error)
      }
    } finally {
      setPending(false)
    }
  }

  const openWinner = onOpenSession
    ? (winnerId: string) => {
        setOpen(false)
        onOpenSession(winnerId)
      }
    : undefined

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Scale className="size-3.5" />
        {t('Blind comparison')}
      </Button>
      {open && (
        <Modal
          open
          closeOnBackdrop={false}
          width={760}
          onClose={pending ? undefined : () => setOpen(false)}
          title={t('Blind comparison')}
          description={t(
            'Compare two independent attempts without seeing which task or model produced each one.',
          )}
        >
          <fieldset disabled={pending} className="space-y-4 px-5 pb-5 pt-2 text-[13px] text-main">
            {active ? (
              <BlindPickCompare
                key={`${active.id}:${active.status}`}
                view={active}
                pending={pending}
                onPick={(input) => void handlePick(input)}
                onBack={() => setActive(null)}
                onOpenSession={openWinner}
              />
            ) : (
              <BlindPickSetup
                sourceSessionId={sessionId}
                tasks={tasks}
                history={history}
                pending={pending}
                onCreate={(input) => void handleCreate(input)}
                onSelect={(item) => setActive(item)}
              />
            )}
          </fieldset>
        </Modal>
      )}
    </>
  )
}
