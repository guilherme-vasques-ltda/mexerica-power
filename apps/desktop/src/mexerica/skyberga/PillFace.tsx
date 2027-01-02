import { MexeriquinhaImage } from '../MexeriquinhaImage'

import type { BarView } from './bar-view.ts'

type Shown = Pick<BarView, 'phase' | 'mascot' | 'steps'>

const SEGMENTS = Array.from({ length: 8 }, (_, i) => {
  const at = (degrees: number) => {
    const turn = ((degrees - 90) * Math.PI) / 180

    return `${(20 + 17.6 * Math.cos(turn)).toFixed(2)} ${(20 + 17.6 * Math.sin(turn)).toFixed(2)}`
  }

  return `M${at(i * 45 + 8)}A17.6 17.6 0 0 1 ${at(i * 45 + 37)}`
})

/** How many of the eight segments stand for what is done. None when nobody knows how much is left. */
function done({ phase, steps }: Shown) {
  return phase === 'working' && steps ? Math.round((steps.at / steps.total) * 8) : null
}

/** Her face inside the eight segments of a tangerine, which say the state beside the word. */
export function PillFace({ view }: { view: Shown }) {
  const full = done(view)

  return (
    <span className="relative flex size-[30px] shrink-0 items-center justify-center">
      <svg
        aria-hidden="true"
        className="skyberga-segments"
        data-phase={view.phase}
        data-counted={full !== null || undefined}
        viewBox="0 0 40 40"
      >
        {SEGMENTS.map((d, i) => (
          <path key={d} d={d} data-done={full !== null && i < full ? true : undefined} />
        ))}
      </svg>
      <span
        key={view.mascot}
        className="skyberga-bar-in flex size-[23px] items-center justify-center overflow-hidden rounded-full bg-avatar-sand"
      >
        <MexeriquinhaImage
          art="berga"
          state={view.mascot}
          animate={view.mascot === 'trabalhando'}
          size={28}
          className="size-[23px] translate-x-[-1%] translate-y-[7%] scale-[1.42] object-contain"
        />
      </span>
    </span>
  )
}
