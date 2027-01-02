// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../../components/Modal.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { fieldClass } from '../../../components/ui/input-group.tsx'
import { toast } from '../../../components/ui/toast.ts'
import { t } from '../../../i18n/index.ts'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout.tsx'
import { workspaceRequest } from '../projectWorkspaceClient.ts'

import { PublishScopePreview } from './PublishScopePreview.tsx'
import { PublishProgress } from './PublishProgress.tsx'
import { errorText, readError, STEPS } from './publish-progress-text.ts'

import type { PublishError, StepState } from './publish-progress-text.ts'
import type { PublishPreview } from '../../../../shared/mexerica/worktree-publish.ts'
import type { WorktreePublishStep, WorktreeRecord } from '../contract.ts'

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
  const [preview, setPreview] = useState<PublishPreview | null>(null)
  const [failed, setFailed] = useState(false)
  const [includeAll, setIncludeAll] = useState(false)
  const [previewVersion, setPreviewVersion] = useState(0)
  const [resume, setResume] = useState<{ head: string; step: number } | null>(null)
  const cancelRequested = useRef(false)
  const started = useRef(false)
  const checkAgainButton = useRef<HTMLButtonElement>(null)
  const finished = STEPS.every((step) => states[step] === 'done')
  const outsideSelection = error?.kind === 'selection-outside-folder' ? error : null
  const missingTarget = preview !== null && !preview.target
  const needsPreview =
    failed || error?.kind === 'selection-changed' || outsideSelection !== null || missingTarget
  const selection =
    preview?.selection.scope === 'all' && (!includeAll || !preview.fileCount)
      ? preview.savedSelection
      : preview?.selection.scope === 'saved' && !preview.savedCount
        ? undefined
        : preview?.selection

  useEffect(() => {
    let current = true

    void workspaceRequest('project-workspaces:publish-preview', teamId, { id: record.id }).then(
      (next) => {
        if (current) setPreview(next)
      },
      (caught: unknown) => {
        if (!current) return
        const failure: PublishError = { ...readError(caught), step: 'commit' }

        setFailed(true)
        if (failure.kind === 'selection-outside-folder') setError(failure)
        else toast.error(errorText(failure))
      },
    )

    return () => {
      current = false
    }
  }, [record.id, teamId, previewVersion])

  useEffect(() => {
    if (outsideSelection && !running) checkAgainButton.current?.focus({ preventScroll: true })
  }, [outsideSelection, running])

  function checkAgain() {
    setPreview(null)
    setResume(null)
    setError(null)
    setFailed(false)
    setIncludeAll(false)
    setStates({ commit: 'pending', push: 'pending', review: 'pending' })
    setPreviewVersion((value) => value + 1)
  }

  async function start() {
    const summary = message.trim()

    if (!summary || started.current || !preview?.target || (!resume && !selection)) return
    started.current = true
    cancelRequested.current = false
    setRunning(true)
    setCancelling(false)
    setError(null)
    const startIndex = resume?.step ?? 0
    let head = resume?.head ?? preview.head

    for (const [index, step] of STEPS.entries()) {
      if (index < startIndex) continue
      if (index > startIndex && cancelRequested.current) {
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
          ...(step === 'commit'
            ? { selection }
            : { expectedHead: head, expectedTarget: preview.target }),
        })

        if (step === 'commit') head = result.sha ?? head
        setResume({ head, step: index + 1 })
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
    started.current = false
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
      description={
        outsideSelection && (
          <p role="alert" className="text-status-danger">
            {errorText(outsideSelection)}
          </p>
        )
      }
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
              {needsPreview ? (
                <Button ref={checkAgainButton} type="button" size="sm" onClick={checkAgain}>
                  {t('Check again')}
                </Button>
              ) : (
                !finished && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!message.trim() || (!resume && !selection)}
                    onClick={() => void start()}
                  >
                    {resume || selection?.scope === 'saved'
                      ? t('Send changes')
                      : t('Save and send')}
                  </Button>
                )
              )}
            </>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4 text-[12.5px]">
        {missingTarget && (
          <p className="text-secondary">
            {t('This folder is not connected to a GitHub repository.')}
          </p>
        )}
        {preview ? (
          <PublishScopePreview
            preview={preview}
            includeAll={includeAll}
            disabled={running || !!resume}
            onIncludeAll={setIncludeAll}
          />
        ) : (
          !failed && (
            <p role="status" className="text-secondary">
              {t('Checking…')}
            </p>
          )
        )}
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
        <PublishProgress states={states} />
        {error && !outsideSelection && (
          <p role="alert" className="text-[12.5px] text-status-danger">
            {errorText(error)}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
