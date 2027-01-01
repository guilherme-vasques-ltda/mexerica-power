// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import {
  AppWindow,
  Circle,
  CircleAlert,
  CircleCheck,
  Globe,
  Keyboard,
  KeyRound,
  MousePointerClick,
  MoveVertical,
  Send,
  SquareMenu,
  TextCursorInput,
  Volume1,
} from 'lucide-react'

import { wordsOf } from './step-line.ts'

import type { SavedStep } from '../../../../shared/mexerica/skyberga-saved/types.ts'

const ICONS: Record<SavedStep['action'], typeof AppWindow> = {
  open_app: AppWindow,
  open_url: Globe,
  keys: Keyboard,
  menu: SquareMenu,
  window_scroll: MoveVertical,
  scroll: MoveVertical,
  click: MousePointerClick,
  double_click: MousePointerClick,
  right_click: MousePointerClick,
  type: TextCursorInput,
  volume: Volume1,
  send: Send,
  yours: KeyRound,
}

export function StepIcon({ step }: { step: SavedStep }) {
  const Icon = ICONS[step.action]

  return <Icon aria-hidden size={14} className="shrink-0 text-tertiary" />
}

export function SavedSteps({ steps }: { steps: readonly SavedStep[] }) {
  return (
    <ul className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">
      {steps.map((step, at) => (
        <li key={at} className="flex items-start gap-2">
          <span className="flex h-[19px] items-center">
            <StepIcon step={step} />
          </span>
          <span dir="auto" className="min-w-0 flex-1 break-words">
            {wordsOf(step)}
          </span>
        </li>
      ))}
    </ul>
  )
}

const MARKS = {
  done: [CircleCheck, 'text-status-success'],
  failed: [CircleAlert, 'text-status-danger'],
  unsure: [CircleAlert, 'text-status-warning'],
  left: [Circle, 'text-tertiary'],
} as const

/** How far a request got: each step, and what was in the way of the one it stopped at. */
export function SavedOutcome({
  steps,
  at,
  why,
  left,
  unsure,
}: {
  steps: readonly SavedStep[]
  at: number
  why: string
  /** Said of each step after it. */
  left: string
  unsure: boolean
}) {
  return (
    <ul className="max-h-60 space-y-1.5 overflow-y-auto pe-6">
      {steps.map((step, index) => {
        const mark = index < at ? 'done' : index > at ? 'left' : unsure ? 'unsure' : 'failed'
        const [Icon, color] = MARKS[mark]
        const note = index === at ? why : index > at ? left : null

        return (
          <li
            key={index}
            data-step={mark}
            className={clsx('flex items-start gap-2', mark === 'left' && 'text-secondary')}
          >
            <Icon aria-hidden size={14} className={clsx('mt-[3px] shrink-0', color)} />
            <span className="min-w-0 flex-1 break-words">
              <span dir="auto">{wordsOf(step)}</span>
              {note && <span className="block text-[12px] leading-4 text-secondary">{note}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
