import './bot-motion.css'

import type { CSSProperties } from 'react'

export type BotMotionState =
  'thinking' | 'working' | 'loading' | 'generating' | 'waiting' | 'asking' | 'ready'

const slices = Array.from({ length: 8 }, (_, i) => (
  <g key={i} transform={`rotate(${String(i * 45)} 32 37)`}>
    <path
      className="mx-segment"
      style={{ '--i': i } as CSSProperties}
      d="M30.1 31.1 25.6 19.7Q24.7 17 27.4 16.5Q32 15.4 36.6 16.5Q39.3 17 38.4 19.7L33.9 31.1Q32 35.3 30.1 31.1"
    />
  </g>
))

/** The surrounding text names the state. No timeline, progress estimate or live region of its own. */
export function BotMotion({ state }: { state: BotMotionState }) {
  const sliced = state === 'loading' || state === 'working' || state === 'generating'

  return (
    <svg
      className="mx-fruit"
      data-motion={state}
      width="20"
      height="20"
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <path className="mx-leaf" d="M32 13Q37 -1 54 3Q48 17 32 13Z" />
      <g className="mx-segments" opacity={sliced ? 1 : 0}>
        {slices}
      </g>
      <g className="mx-whole" opacity={sliced ? 0 : 1}>
        <circle cx="32" cy="37" r="21" />
        {state === 'thinking' && (
          <g className="mx-thought">
            <path d="M17 30Q19 26 22 24" />
            <path d="M26 22Q29 21 32 21" />
            <path d="M36 21.5Q39 22 42 24.5" />
          </g>
        )}
        {state === 'ready' ? (
          <path className="mx-done" d="m22 37 7 7 14-15" />
        ) : (
          <g className="mx-look">
            <g className="mx-eyes">
              <circle cx="25" cy="38" r="3.5" />
              <circle cx="39" cy="38" r="3.5" />
            </g>
          </g>
        )}
      </g>
    </svg>
  )
}

/** A quiet citrus sunrise occupies the image frame until there is a real preview. */
export function ImagePlaceholder() {
  return (
    <svg
      className="mx-orchard"
      viewBox="0 0 480 270"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g className="mx-sun">
        <circle cx="254" cy="133" r="44" fill="rgb(var(--color-line-brand))" />
        <path d="M254 84Q265 55 300 63Q287 91 254 84Z" />
      </g>
      <path opacity=".08" d="M0 186Q94 111 219 179T480 155V270H0Z" />
      <path opacity=".11" d="M0 216Q144 258 267 176T480 151V270H0Z" />
      <path opacity=".12" d="M0 213Q138 153 276 219T480 199V270H0Z" />
    </svg>
  )
}
