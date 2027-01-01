// The centered message of the first time, a failure or a page the reader cannot see.
import type { ReactNode } from 'react'

export function WikiBlank({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode
  title: string
  body?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="m-auto max-w-[440px] p-6 text-center">
      {icon && <div className="mb-4 flex justify-center">{icon}</div>}
      <h1 className="text-[22px] leading-[1.25] font-bold tracking-[-0.01em] text-primary">
        {title}
      </h1>
      {body && <p className="mt-1.5 mb-4 text-[15px] leading-[1.65] text-secondary">{body}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}
