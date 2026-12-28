import { Armchair, DoorOpen, Store, TreeDeciduous } from 'lucide-react'

import type { LayoutPlanBlock } from '@mexerica/chat-ui'

type Symbol = LayoutPlanBlock['props']['places'][number]['symbol']

const orange = 'rgb(var(--color-line-brand))'
const leaf = 'rgb(var(--color-status-success))'
const ink = 'rgb(var(--color-text-secondary))'
const paper = 'rgb(var(--color-surface-sheet))'
const flower = 'rgb(var(--color-status-attention))'
const rind = 'rgb(var(--color-action-primary))'

const goods = {
  fruit: (
    <g fill={orange}>
      {[38, 61, 49].map((x, i) => (
        <g key={x} transform={`translate(${x} ${i === 2 ? 16 : 28})`}>
          <circle r="11" />
          <path d="M0 -11Q2 -17 11 -15Q9 -9 0 -11" fill={leaf} />
        </g>
      ))}
    </g>
  ),
  bread: (
    <g transform="rotate(-22 50 22)">
      <rect x="23" y="10" width="54" height="24" rx="12" fill={rind} />
      <path d="M39 10L43 19M50 10L54 19M61 10L65 19" stroke={paper} strokeWidth="3.5" />
    </g>
  ),
  flowers: (
    <g>
      {[34, 65, 49].map((x, i) => (
        <g
          key={x}
          transform={`translate(${x} ${i === 2 ? 23 : 14})`}
          fill={i === 1 ? orange : flower}
        >
          <path d="M0 5v22" stroke={leaf} strokeWidth="3.5" />
          {[0, 1, 2, 3, 4].map((j) => (
            <ellipse key={j} cy="-7" rx="4.5" ry="6.5" transform={`rotate(${j * 72})`} />
          ))}
          <circle r="4.5" fill={paper} />
        </g>
      ))}
    </g>
  ),
  coffee: (
    <g>
      <path d="M29 14h36v7a18 17 0 0 1 -36 0Z" fill={leaf} />
      <circle cx="66" cy="22" r="7" fill="none" stroke={leaf} strokeWidth="4" />
      <path d="M42 11q4-4 0-9m11 9q4-4 0-9" stroke={ink} strokeWidth="2" fill="none" />
    </g>
  ),
  dairy: (
    <g>
      <path fill={orange} d="M24 22L66 5Q78 9 76 31L24 39Z" />
      <path fill={rind} d="M24 22L66 5Q73 7 76 16Z" />
      <circle cx="43" cy="29" r="4" fill={paper} />
      <circle cx="65" cy="23" r="3" fill={paper} />
    </g>
  ),
  honey: (
    <g>
      <rect x="35" y="8" width="30" height="31" rx="8" fill={orange} />
      <rect x="37" y="3" width="26" height="7" rx="2" fill={ink} />
      <path d="M35 20h30v11H35Z" fill={paper} />
      <circle cx="50" cy="25" r="4" fill={rind} />
    </g>
  ),
}

const colors = {
  fruit: orange,
  bread: rind,
  flowers: flower,
  coffee: leaf,
  dairy: orange,
  honey: leaf,
}
const icons = { store: Store, seat: Armchair, tree: TreeDeciduous, door: DoorOpen }

/** The market illustration moves with its name. A generic place never implies a particular trade. */
export function PlaceDrawing({ symbol = 'store' }: { symbol?: Symbol }) {
  if (symbol === 'store' || symbol === 'seat' || symbol === 'tree' || symbol === 'door') {
    const Icon = icons[symbol]

    return <Icon aria-hidden className="h-10 w-7" strokeWidth={1.65} />
  }
  const color = colors[symbol]

  return (
    <svg viewBox="0 0 100 70" aria-hidden className="h-10 w-full max-w-16">
      {goods[symbol]}
      <rect x="8" y="38" width="84" height="28" rx="5" fill={color} />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <path key={i} d={`M${8 + i * 12} 38h12v13q-6 9-12 0Z`} fill={i % 2 ? paper : color} />
      ))}
      <path
        d="M8 51q6 9 12 0q6 9 12 0q6 9 12 0q6 9 12 0q6 9 12 0q6 9 12 0q6 9 12 0"
        fill="none"
        stroke={ink}
        opacity=".22"
        strokeWidth="2.5"
      />
    </svg>
  )
}
