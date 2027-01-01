// Small drawings of an issue: its state as segments of the fruit, priority and people.
import { ChevronDown, ChevronsUp, Equal, Flame, Minus } from 'lucide-react'

import { Avatar } from '../../components/Avatar'

import { linearColor } from './model'

import type { Label, Person, StateType } from '../../../shared/mexerica/project-issues/model'

function segment(index: number) {
  const step = Math.PI / 3
  const from = index * step - Math.PI / 2 + 0.1
  const to = (index + 1) * step - Math.PI / 2 - 0.1
  const at = (radius: number, angle: number) =>
    `${(8 + radius * Math.cos(angle)).toFixed(2)} ${(8 + radius * Math.sin(angle)).toFixed(2)}`

  return `M${at(0.9, (from + to) / 2)}L${at(5, from)}A5 5 0 0 1 ${at(5, to)}Z`
}

export function StateMark({
  type,
  color,
  fill = 0,
  className = 'h-4 w-4',
}: {
  type: StateType
  color: string
  fill?: number
  className?: string
}) {
  const paint = color.startsWith('rgb(') ? color : linearColor(color)
  const closed = type === 'completed' || type === 'canceled' || type === 'duplicate'

  return (
    <svg className={`shrink-0 ${className}`} viewBox="0 0 16 16" aria-hidden>
      {closed ? (
        <>
          <circle cx="8" cy="8" r="7.2" fill={paint} />
          <path
            className="stroke-surface-sheet"
            d={type === 'completed' ? 'M5 8.2 7.2 10.3 11 6' : 'm5.8 5.8 4.4 4.4m0-4.4-4.4 4.4'}
            fill="none"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle
            cx="8"
            cy="8"
            r="6.7"
            fill="none"
            stroke={paint}
            strokeWidth="1.5"
            strokeDasharray={type === 'backlog' ? '2.2 2' : undefined}
          />
          {Array.from({ length: fill }, (_, index) => (
            <path key={index} d={segment(index)} fill={paint} />
          ))}
        </>
      )}
    </svg>
  )
}

const PRIORITY = [
  { Icon: Minus, tone: 'text-tertiary' },
  { Icon: Flame, tone: 'text-status-danger' },
  { Icon: ChevronsUp, tone: 'text-status-attention' },
  { Icon: Equal, tone: 'text-primary' },
  { Icon: ChevronDown, tone: 'text-tertiary' },
]

export function PriorityMark({ priority }: { priority: number }) {
  const { Icon, tone } = PRIORITY[priority] ?? PRIORITY[0]!

  return <Icon className={`h-4 w-4 shrink-0 ${tone}`} strokeWidth={1.8} aria-hidden />
}

export function PersonMark({ person, size = 20 }: { person: Person | null; size?: number }) {
  if (!person)
    return (
      <span
        aria-hidden
        className="inline-block shrink-0 rounded-full border-[1.5px] border-dashed border-current text-tertiary"
        style={{ width: size, height: size }}
      />
    )

  return (
    <span aria-hidden className="inline-flex shrink-0">
      <Avatar
        src={person.avatarUrl ?? undefined}
        name={person.name}
        size={size}
        className="rounded-full"
      />
    </span>
  )
}

export function Dot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: linearColor(color) }}
    />
  )
}

export function LabelPill({ label }: { label: Label }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line-control px-2 py-px text-[12px] text-secondary">
      <Dot color={label.color} />
      {label.name}
    </span>
  )
}

export function ProgressRing({ done, total }: { done: number; total: number }) {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" aria-hidden>
      <circle className="stroke-line-control" cx="8" cy="8" r="6" fill="none" strokeWidth="3" />
      <circle
        className="stroke-status-success"
        cx="8"
        cy="8"
        r="6"
        fill="none"
        strokeWidth="3"
        pathLength="100"
        strokeDasharray={`${(100 * done) / total} 100`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  )
}
