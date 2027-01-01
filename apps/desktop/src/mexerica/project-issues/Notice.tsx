// A whole area that has something to say instead of issues, with the fruit's segments on top.
import { StateMark } from './marks'

import type { ReactNode } from 'react'

export function Notice({
  title,
  text,
  children,
}: {
  title: string
  text: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="m-auto flex max-w-[430px] flex-col items-center px-4 py-7 text-center">
      <StateMark
        type="started"
        color="rgb(var(--color-line-brand))"
        fill={4}
        className="h-[52px] w-[52px]"
      />
      <h2 className="mb-1.5 mt-3 text-[18px] font-semibold text-main">{title}</h2>
      <p className="mb-4 text-[13px] text-secondary">{text}</p>
      {children && <div className="flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}
