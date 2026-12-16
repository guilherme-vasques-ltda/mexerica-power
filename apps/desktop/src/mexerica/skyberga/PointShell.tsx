import { X } from 'lucide-react'

import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { sky } from './copy.ts'

import type { KeyboardEvent, ReactNode } from 'react'

/** The paper every Point and Ask card is drawn on. */
export const POINT_FRAME =
  'w-[444px] max-w-full space-y-2.5 rounded-[18px] border border-line-control bg-surface-sheet p-3 font-sans text-main shadow-[0_18px_50px_rgba(0,0,0,0.28)]'

/** The frame of a Point and Ask card: Berga, what happened, and a way out in the corner. */
export function PointShell({
  title,
  subtitle,
  onClose,
  onKeyDown,
  children,
}: {
  title: string
  subtitle: string
  onClose: () => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  children: ReactNode
}) {
  return (
    <section role="group" aria-label={title} onKeyDown={onKeyDown} className={POINT_FRAME}>
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-avatar-sand">
          <MexeriquinhaImage
            art="berga"
            state="precisa-resposta"
            size={32}
            className="size-8 object-contain"
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-bold leading-5">{title}</p>
          <p className="text-[12px] leading-4 text-secondary">{subtitle}</p>
        </div>
        <button
          type="button"
          aria-label={sky('Discard')}
          onClick={onClose}
          className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <X aria-hidden size={15} />
        </button>
      </header>
      {children}
    </section>
  )
}
