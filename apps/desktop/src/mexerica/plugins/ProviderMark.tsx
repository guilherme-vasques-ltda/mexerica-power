// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Provider } from './contract'

const marks = {
  capy: { text: 'Ca', color: '#91bda3', background: 'rgba(111, 165, 133, .14)' },
  devin: { text: 'De', color: '#91bce8', background: 'rgba(98, 155, 218, .14)' },
  cursor: { text: 'Cu', color: '#b7aecb', background: 'rgba(162, 146, 191, .14)' },
  paradev: { text: 'Pa', color: '#c4bb85', background: 'rgba(173, 159, 83, .14)' },
  t3: { text: 'T3', color: '#c8a9d8', background: 'rgba(171, 122, 197, .14)' },
} as const

/** Local, consistent monograms: no network images or implied vendor artwork. */
export function ProviderMark({ provider }: { provider: Provider }) {
  const mark = marks[provider]

  return (
    <span
      aria-hidden
      className="plugin-provider-mark"
      style={{ color: mark.color, background: mark.background }}
    >
      {mark.text}
    </span>
  )
}
