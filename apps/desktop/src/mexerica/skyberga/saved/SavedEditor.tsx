// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Reorder, useDragControls, useReducedMotion } from 'framer-motion'
import { CircleAlert, GripVertical, Plus, X } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { fieldClass, InputGroup, InputGroupInput } from '../../../components/ui/input-group'
import { MAX_SAVED_STEPS, NAME_MAX } from '../../../../shared/mexerica/skyberga-saved/types.ts'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { sky } from '../copy.ts'

import { problemText } from './saved-copy.ts'
import { StepIcon } from './SavedSteps'
import { asksFirst, wordsOf } from './step-line.ts'

import type {
  EditedStep,
  SavedReply,
  SavedRequest,
  SavedStep,
} from '../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SendSaved } from './useSaved.ts'

type Draft = { key: number; text: string; was?: SavedStep }
/** What is wrong, and the step it is about. Without one, it is about the name. */
type Problem = { text: string; key: number | null; name: boolean }

const STEP = 'flex h-7 min-w-0 flex-1 items-center rounded-md px-1.5'

const edited = ({ text, was }: Draft): EditedStep =>
  was && wordsOf(was) === text ? { step: was } : { text, ...(was && { was }) }

function StepRow({
  draft,
  problem,
  onText,
  onMove,
  onRemove,
}: {
  draft: Draft
  problem: string | null
  onText: (text: string) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}) {
  const controls = useDragControls()
  const still = useReducedMotion()
  const id = `saved-step-${String(draft.key)}`

  return (
    <Reorder.Item
      as="li"
      value={draft}
      dragListener={false}
      dragControls={controls}
      transition={still ? { duration: 0 } : undefined}
      className="bg-surface px-1.5 py-1.5 first:rounded-t-lg"
    >
      <div className="flex min-h-7 items-center gap-2">
        <button
          type="button"
          aria-label={`${sky('Move step')}: ${draft.text}`}
          title={sky('Move step')}
          className="shrink-0 cursor-grab touch-none rounded text-tertiary outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
          onPointerDown={(event) => controls.start(event)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            onMove(event.key === 'ArrowUp' ? -1 : 1)
          }}
        >
          <GripVertical aria-hidden size={14} />
        </button>
        {draft.was ? (
          <StepIcon step={draft.was} />
        ) : (
          <Plus aria-hidden size={14} className="shrink-0 text-tertiary" />
        )}
        <InputGroup className={clsx(STEP, problem && 'ring-1 ring-status-danger')}>
          <InputGroupInput
            aria-label={sky('Step')}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? id : undefined}
            dir="auto"
            spellCheck={false}
            value={draft.text}
            onChange={(event) => onText(event.target.value)}
            className="text-[13px]"
          />
        </InputGroup>
        {draft.was && asksFirst(draft.was) && (
          <span className="shrink-0 text-[12px] text-secondary">{sky('asks first')}</span>
        )}
        <IconButton size="sm" label={sky('Remove step')} icon={<X />} onClick={onRemove} />
      </div>
      {problem && (
        <p id={id} role="alert" className="ms-11 mt-0.5 text-[12px] text-status-danger">
          {problem}
        </p>
      )}
    </Reorder.Item>
  )
}

/** A request to change, or a new one written from nothing. */
export function SavedEditor({
  request,
  send,
  onRemove,
  onClose,
}: {
  request: SavedRequest | null
  send: SendSaved
  onRemove: (id: string) => Promise<SavedReply | null>
  onClose: () => void
}) {
  const [name, setName] = useState(request?.name ?? '')
  const [steps, setSteps] = useState<Draft[]>(() =>
    (request?.steps ?? []).map((was, key) => ({ key, was, text: wordsOf(was) })),
  )
  const [next, setNext] = useState(steps.length)
  const [added, setAdded] = useState('')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [saving, setSaving] = useState(false)

  const withAdded = () => (added.trim() ? [...steps, { key: next, text: added.trim() }] : steps)
  const add = () => {
    if (!added.trim()) return
    setSteps(withAdded())
    setNext(next + 1)
    setAdded('')
  }
  const move = (at: number, by: -1 | 1) => {
    const to = at + by
    const moved = steps[at]

    if (!moved || to < 0 || to >= steps.length) return
    setSteps(steps.toSpliced(at, 1).toSpliced(to, 0, moved))
  }

  async function save() {
    const all = withAdded().filter(({ text }) => text.trim())

    add()
    setSaving(true)
    const reply = await send({
      type: 'save',
      name,
      steps: all.map(edited),
      ...(request && { id: request.id }),
    })

    setSaving(false)
    const text = problemText(reply, name.trim())

    if (!text) return onClose()
    const failed = reply && !reply.ok ? reply : null
    const named = ['command', 'invalid', 'taken'].includes(failed?.problem ?? '')

    setProblem({
      text,
      key: failed?.at === undefined ? null : (all[failed.at]?.key ?? null),
      name: named || (failed?.problem === 'secret' && failed.at === undefined),
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={sky(request ? 'Edit request' : 'New request')}
      width={480}
      focusFirstControl={!request}
      footer={
        <ModalFooter
          status={
            request && (
              <Button
                size="sm"
                variant="ghost"
                className="-ms-2.5 text-status-danger"
                onClick={() =>
                  void onRemove(request.id).then((reply) => {
                    if (reply?.ok) onClose()
                  })
                }
              >
                {sky('Delete request')}
              </Button>
            )
          }
        >
          <Button size="sm" variant="secondary" onClick={onClose}>
            {sky('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={saving || !name.trim() || withAdded().length === 0}
            onClick={() => void save()}
          >
            {sky('Save')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <label className="block">
          <span className="mb-1 block text-[12px] text-secondary">{sky('Name')}</span>
          <input
            dir="auto"
            value={name}
            maxLength={NAME_MAX}
            aria-invalid={problem?.name ? true : undefined}
            onChange={(event) => {
              setName(event.target.value)
              setProblem(null)
            }}
            className={clsx(fieldClass, 'h-9 text-[13px]')}
          />
        </label>
        {problem?.key === null && (
          <p
            role="alert"
            className="mt-1 flex items-start gap-1.5 text-[12px] leading-4 text-status-danger"
          >
            <CircleAlert aria-hidden size={13} className="mt-px shrink-0" />
            {problem.text}
          </p>
        )}
        <p className="mb-1 mt-4 text-[12px] text-secondary">{sky('Steps')}</p>
        <div className="divide-y divide-line-control/60 rounded-lg border border-line-control">
          <Reorder.Group
            as="ul"
            axis="y"
            values={steps}
            onReorder={setSteps}
            className="divide-y divide-line-control/60 empty:hidden"
          >
            {steps.map((draft, at) => (
              <StepRow
                key={draft.key}
                draft={draft}
                problem={problem?.key === draft.key ? problem.text : null}
                onText={(text) => {
                  setSteps(steps.with(at, { ...draft, text }))
                  setProblem(null)
                }}
                onMove={(by) => move(at, by)}
                onRemove={() => {
                  setSteps(steps.toSpliced(at, 1))
                  setProblem(null)
                }}
              />
            ))}
          </Reorder.Group>
          {steps.length < MAX_SAVED_STEPS && (
            <div className="flex h-10 items-center gap-2 px-1.5">
              <span className="w-3.5" />
              <Plus aria-hidden size={14} className="shrink-0 text-tertiary" />
              <InputGroup className={STEP}>
                <InputGroupInput
                  aria-label={sky('New step')}
                  placeholder={sky('New step, like “open Slack”')}
                  dir="auto"
                  spellCheck={false}
                  value={added}
                  onChange={(event) => setAdded(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    add()
                  }}
                  className="text-[13px] placeholder:text-tertiary"
                />
              </InputGroup>
            </div>
          )}
        </div>
      </ModalBody>
    </Modal>
  )
}
