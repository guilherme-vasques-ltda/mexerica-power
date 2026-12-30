// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check, Circle, CircleAlert, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../../api/errors.ts'
import { Modal } from '../../../components/Modal.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { fieldClass } from '../../../components/ui/input-group.tsx'
import { t } from '../../../i18n/index.ts'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout.tsx'
import { workspaceRequest } from '../projectWorkspaceClient.ts'

import { PublishOverview } from './PublishOverview.tsx'

import type { WorktreePublishStep, WorktreeRecord } from '../contract.ts'

type StepState = 'pending' | 'active' | 'done' | 'stopped'
type ErrorKind =
  | 'secret-files'
  | 'not-github'
  | 'unsafe-config'
  | 'auth'
  | 'rejected'
  | 'network'
  | 'cancelled'
  | 'unknown'
type PublishError = { kind: ErrorKind; files?: string[]; step: WorktreePublishStep }

const STEPS: WorktreePublishStep[] = ['commit', 'push', 'review']
const LABELS: Record<WorktreePublishStep, () => string> = {
  commit: () => t('Saving|publish'),
  push: () => t('Sending|publish'),
  review: () => t('Opening review'),
}
const STATES: Record<StepState, () => string> = {
  pending: () => t('Waiting|publish'),
  active: () => t('In progress|publish'),
  done: () => t('Done|publish'),
  stopped: () => t('Stopped|publish'),
}
const ICONS = {
  pending: Circle,
  active: Loader2,
  done: Check,
  stopped: CircleAlert,
}
const COLORS: Record<StepState, string> = {
  pending: 'text-tertiary',
  active: 'text-action-primary',
  done: 'text-status-success',
  stopped: 'text-status-danger',
}
const KINDS: Record<string, ErrorKind> = {
  'secret-files': 'secret-files',
  'not-github': 'not-github',
  'unsafe-config': 'unsafe-config',
  auth: 'auth',
  rejected: 'rejected',
  network: 'network',
  cancelled: 'cancelled',
  'not-found': 'auth',
}

function readError(error: unknown): { kind: ErrorKind; files?: string[] } {
  const parsed = parseAtlasError(error)
  const kind = parsed.code ? (KINDS[parsed.code] ?? 'unknown') : 'unknown'
  const files =
    parsed.details &&
    typeof parsed.details === 'object' &&
    'files' in parsed.details &&
    Array.isArray(parsed.details.files)
      ? parsed.details.files.filter((item): item is string => typeof item === 'string')
      : undefined

  return files ? { kind, files } : { kind }
}

function errorText(error: PublishError) {
  if (error.kind === 'secret-files')
    return t(
      'Some files look like secrets and were not saved: {files}. Add them to .gitignore and try again.',
      { files: (error.files ?? []).join(', ') },
    )
  if (error.kind === 'not-github') return t('This folder is not connected to a GitHub repository.')
  if (error.kind === 'unsafe-config')
    return t(
      'This repository has Git settings that could send your access elsewhere. Remove them and try again.',
    )
  if (error.kind === 'auth')
    return t(
      "Your GitHub account can't send to this repository. Check the connection in GitHub settings.",
    )
  if (error.kind === 'rejected') return t('The branch changed on GitHub. Update it before sending.')
  if (error.kind === 'network')
    return t("Couldn't reach GitHub. Check your connection and try again.")
  if (error.kind === 'cancelled')
    return t('Stopped at {step}. What was already saved stays on this computer.', {
      step: LABELS[error.step](),
    })

  return t("Couldn't save and send the changes. Try again.")
}

async function openExternally(url: string) {
  try {
    if (typeof window.api.appOpenExternal === 'function') await window.api.appOpenExternal(url)
  } catch {
    // The address stays visible in the link for copying.
  }
}

export function PublishDialog({
  record,
  teamId,
  suggestedMessage,
  onClose,
  onDone,
}: {
  record: WorktreeRecord
  teamId: string
  suggestedMessage?: string
  onClose: () => void
  onDone?: () => unknown
}) {
  const [message, setMessage] = useState(suggestedMessage ?? '')
  const [states, setStates] = useState<Record<WorktreePublishStep, StepState>>({
    commit: 'pending',
    push: 'pending',
    review: 'pending',
  })
  const [running, setRunning] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState<PublishError | null>(null)
  const [pull, setPull] = useState(record.pullUrl ? { url: record.pullUrl } : null)
  const cancelRequested = useRef(false)
  const finished = STEPS.every((step) => states[step] === 'done')

  async function start() {
    const summary = message.trim()

    if (!summary || running) return
    cancelRequested.current = false
    setRunning(true)
    setCancelling(false)
    setError(null)
    setStates({ commit: 'pending', push: 'pending', review: 'pending' })
    for (const [index, step] of STEPS.entries()) {
      if (index > 0 && cancelRequested.current) {
        setStates((prev) => ({ ...prev, [step]: 'stopped' }))
        setError({ kind: 'cancelled', step })
        break
      }
      setStates((prev) => ({ ...prev, [step]: 'active' }))
      try {
        const result = await workspaceRequest('project-workspaces:publish', teamId, {
          id: record.id,
          step,
          message: summary,
        })

        setStates((prev) => ({ ...prev, [step]: 'done' }))
        if (result.pullUrl) setPull({ url: result.pullUrl })
        try {
          await onDone?.()
        } catch {
          // The dialog still shows the step result.
        }
      } catch (caught) {
        setStates((prev) => ({ ...prev, [step]: 'stopped' }))
        setError({ ...readError(caught), step })
        break
      }
    }
    setRunning(false)
    setCancelling(false)
  }

  async function cancel() {
    if (!running || cancelling) return
    cancelRequested.current = true
    setCancelling(true)
    try {
      await workspaceRequest('project-workspaces:publish-cancel', teamId, { id: record.id })
    } catch {
      // The current step still ends on its own.
    }
  }

  return (
    <Modal
      open
      onClose={running ? undefined : onClose}
      title={t('Save, send and open review')}
      width={480}
      closeOnBackdrop={false}
      footer={
        <ModalFooter>
          {running ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={cancelling}
              onClick={() => void cancel()}
            >
              {t('Cancel')}
            </Button>
          ) : (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                {t('Close')}
              </Button>
              {pull && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void openExternally(pull.url)}
                >
                  {t('Open review')}
                </Button>
              )}
              {!finished && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!message.trim()}
                  onClick={() => void start()}
                >
                  {t('Save and send')}
                </Button>
              )}
            </>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4 text-[12.5px]">
        {!running && !finished && <PublishOverview teamId={teamId} id={record.id} />}
        <label className="flex flex-col gap-1.5">
          <span className="text-secondary">{t('Summary of the changes')}</span>
          <textarea
            className={clsx(fieldClass, 'min-h-20 resize-y py-2')}
            maxLength={2000}
            value={message}
            disabled={running}
            onChange={(event) => setMessage(event.currentTarget.value)}
          />
        </label>
        <ol className="flex flex-col gap-2" aria-live="polite">
          {STEPS.map((step) => {
            const state = states[step]
            const Icon = ICONS[state]
            const color = COLORS[state]

            return (
              <li key={step} className="flex items-center gap-2">
                <Icon
                  aria-hidden
                  className={clsx(
                    'size-4 shrink-0',
                    color,
                    state === 'active' && 'animate-spin motion-reduce:animate-none',
                  )}
                />
                <span className="font-medium text-primary">{LABELS[step]()}</span>
                <span className={clsx('text-[12px]', color)}>{STATES[state]()}</span>
              </li>
            )
          })}
        </ol>
        {error && (
          <p role="alert" className="text-[12.5px] text-status-danger">
            {errorText(error)}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
