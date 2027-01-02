import { useRef, useState } from 'react'

import { api, parseAtlasError } from '../../api'
import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { useConversationLifecycleEnabled } from '../conversation-lifecycle/preference'
import { TaskLifecycleButtons } from '../conversation-lifecycle/TaskLifecycleActions'
import { WokeBadge } from '../conversation-lifecycle/WokeBadge'
import { PrWatchPanel } from '../pr-watch/PrWatchPanel'

import { actionLabel } from './model'
import { StateWord, WhoCell } from './parts'

import type { AreaTask } from './model'

type Sent = 'idle' | 'sending' | 'sent' | 'stopping' | 'stopped'

/** A task opened here: what it is, its one action, and, for the person's own working task, an
 *  instruction without interrupting or a stop they confirm first. Anything else opens the chat. */
export function NativeTaskDialog({
  teamId,
  task,
  onOpenConversation,
  onClose,
}: {
  teamId: string
  task: AreaTask
  onOpenConversation: (sessionId: string) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<Sent>('idle')
  const [confirmStop, setConfirmStop] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // A second click before the first answer sends nothing more.
  const busy = useRef(false)
  const sessionId = task.sessionId ?? ''
  const lifecyclePref = useConversationLifecycleEnabled()
  const lifecycleOn = lifecyclePref && Boolean(task.lifecycle)
  const live = task.own === true && task.state === 'working' && phase !== 'stopped'
  const open = () => {
    onOpenConversation(sessionId)
    onClose()
  }
  const steer = () => {
    const prompt = text.trim()

    if (!prompt || busy.current) return
    busy.current = true
    setPhase('sending')
    setProblem(null)
    api.agentSteerConversation(sessionId, prompt, teamId).then(
      () => {
        busy.current = false
        setText('')
        setPhase('sent')
      },
      (error: unknown) => {
        busy.current = false
        setPhase('idle')
        setProblem(
          parseAtlasError(error).code === 'runtime_steering_unavailable'
            ? t('This task cannot take an instruction now. Open the conversation to write to it.')
            : t('Could not send the instruction. Nothing was sent.'),
        )
      },
    )
  }
  const stop = () => {
    if (busy.current) return
    busy.current = true
    setPhase('stopping')
    setProblem(null)
    api.agentCancelRuntime(sessionId, teamId).then(
      () => {
        busy.current = false
        setConfirmStop(false)
        setPhase('stopped')
      },
      () => {
        busy.current = false
        setPhase('idle')
        setProblem(t('Could not stop the task. It may still be working.'))
      },
    )
  }

  return (
    <Modal open onClose={onClose} title={task.title || t('Untitled task')} width={560}>
      <div className="projects-detail space-y-4 p-5 text-sm">
        <p className="flex flex-wrap items-center gap-3">
          <StateWord state={task.state} />
          {lifecycleOn && <WokeBadge reason={task.lifecycle?.wokeReason} />}
          <WhoCell task={task} />
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="plugin-button primary" onClick={open}>
            {task.own && task.state === 'stopped' ? t('Continue') : actionLabel(task.state)}
          </button>
          {live && !confirmStop && (
            <button type="button" className="plugin-button" onClick={() => setConfirmStop(true)}>
              {t('Stop for now')}
            </button>
          )}
        </div>
        {lifecycleOn && task.sessionId && task.lifecycle && (
          <TaskLifecycleButtons
            teamId={teamId}
            sessionId={task.sessionId}
            lifecycle={task.lifecycle}
            canArchive={task.canArchive}
          />
        )}
        {live && confirmStop && (
          <div className="projects-confirm" role="group" aria-label={t('Stop for now')}>
            <p>{t('Stop this task now? It ends its current work; you can continue it later.')}</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="plugin-button primary"
                disabled={phase === 'stopping'}
                onClick={stop}
              >
                {t('Stop for now')}
              </button>
              <button type="button" className="plugin-button" onClick={() => setConfirmStop(false)}>
                {t('Cancel')}
              </button>
            </div>
          </div>
        )}
        {live && (
          <form
            className="projects-ask"
            onSubmit={(event) => {
              event.preventDefault()
              steer()
            }}
          >
            <input
              value={text}
              maxLength={4000}
              onChange={(event) => setText(event.target.value)}
              placeholder={t('Send an instruction without stopping it')}
              aria-label={t('Send an instruction')}
            />
            <button
              type="submit"
              className="plugin-button"
              disabled={!text.trim() || phase === 'sending'}
            >
              {t('Send')}
            </button>
          </form>
        )}
        {phase === 'sent' && <p role="status">{t('Instruction sent.')}</p>}
        {phase === 'stopped' && (
          <p role="status">{t('Stop requested. To continue, open the conversation.')}</p>
        )}
        {problem && <p role="alert">{problem}</p>}
        <PrWatchPanel sessionId={sessionId} teamId={teamId} />
      </div>
    </Modal>
  )
}
