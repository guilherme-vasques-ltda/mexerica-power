import type { OptionDetail } from './model'
import type { ReactNode } from 'react'

/** An option's words: its text and, under it, what picking it leads to. */
export function OptionText({ option, detail }: { option: ReactNode; detail?: OptionDetail }) {
  return (
    <span className="min-w-0 flex-1 text-left">
      {option}
      {detail?.effect && (
        <span dir="auto" className="block text-[12px] text-secondary">
          {detail.effect}
        </span>
      )}
    </span>
  )
}
