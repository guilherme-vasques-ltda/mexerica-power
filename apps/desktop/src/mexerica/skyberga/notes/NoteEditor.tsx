// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useId, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { NOTE_MAX } from '../../../../shared/mexerica/skyberga-notes.ts'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { MexeriquinhaImage } from '../../MexeriquinhaImage'
import { sky } from '../copy.ts'

import { problemText } from './problem-text.ts'

import type { AppNote, SkybergaNotesBridge } from '../../../../shared/mexerica/skyberga-notes.ts'

/** What is wrong, and where. Only what is in the text keeps it from being saved again as it is. */
type Problem = { text: string; of: 'app' | 'text' | 'save' }

const LABEL = 'mb-1 block text-[12px] text-secondary'

/** A note to change, or a new one. */
export function NoteEditor({
  note,
  list,
  send,
  onRemove,
  onClose,
}: {
  note: AppNote | null
  list: readonly AppNote[]
  send: SkybergaNotesBridge
  onRemove: () => void
  onClose: () => void
}) {
  const [app, setApp] = useState(note?.app ?? null)
  const [text, setText] = useState(note?.text ?? '')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [busy, setBusy] = useState(false)
  const wrong = useId()
  const was = note?.app.bundleId

  async function choose() {
    setBusy(true)
    const reply = await send({ type: 'pick' })

    setBusy(false)
    const picked = reply?.ok ? reply.picked : null
    const other = list.find((one) => one.app.bundleId === picked?.bundleId)
    const refused =
      other && picked?.bundleId !== was
        ? problemText({ ok: false, problem: 'taken', app: other.app.name })
        : problemText(reply)

    if (refused) return setProblem({ text: refused, of: 'app' })
    if (!picked) return
    setApp(picked)
    if (problem?.of === 'app') setProblem(null)
  }

  async function save() {
    if (!app) return
    setBusy(true)
    const reply = await send({ type: 'save', app, text, ...(was && { was }) })

    setBusy(false)
    const refused = problemText(reply)

    if (!refused) return onClose()
    const why = reply && !reply.ok ? reply.problem : null

    setProblem({
      text: refused,
      of: why === 'secret' ? 'text' : why === 'taken' || why === 'protected' ? 'app' : 'save',
    })
  }

  const alert = problem && (
    <p id={wrong} role="alert" className="mt-1 text-[12px] leading-4 text-status-danger">
      {problem.text}
    </p>
  )
  const secret = problem?.of === 'text'

  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={sky(note ? 'Edit note' : 'New note')}
      width={480}
      focusFirstControl={false}
      footer={
        <ModalFooter
          status={
            note && (
              <Button
                size="sm"
                variant="ghost"
                className="-ms-2.5 text-status-danger"
                onClick={onRemove}
              >
                {sky('Delete note')}
              </Button>
            )
          }
        >
          <Button size="sm" variant="secondary" onClick={onClose}>
            {sky('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={busy || !app || !text.trim() || secret}
            onClick={() => void save()}
          >
            {sky('Save')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <span className={LABEL}>{sky('App|note')}</span>
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span
            dir="auto"
            className={clsx('min-w-0 break-words text-[13px]', app ? 'text-main' : 'text-tertiary')}
          >
            {app?.name ?? sky('None chosen')}
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void choose()}>
            {sky(app ? 'Change|note' : 'Choose app')}
          </Button>
        </div>
        {problem?.of === 'app' && alert}
        <label className="mt-4 block">
          <span className={LABEL}>{sky('What to do in it')}</span>
          <textarea
            dir="auto"
            rows={3}
            value={text}
            maxLength={NOTE_MAX}
            placeholder={sky('For example: sign “Best, Ana”')}
            aria-invalid={secret || undefined}
            aria-describedby={secret ? wrong : undefined}
            onChange={(event) => {
              setText(event.target.value)
              setProblem(null)
            }}
            className={`${fieldClass} resize-none py-2 text-[13px]`}
          />
        </label>
        {problem?.of !== 'app' && alert}
        <div className="mt-3 flex items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-avatar-sand">
            <MexeriquinhaImage
              art="berga"
              state="livre"
              size={24}
              className="size-6 object-contain"
            />
          </span>
          <p className="text-[12px] leading-4 text-tertiary">
            {sky('A note does not change what I ask you before doing something.')}
          </p>
        </div>
      </ModalBody>
    </Modal>
  )
}
