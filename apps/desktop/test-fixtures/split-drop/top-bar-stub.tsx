import type { ReactNode } from 'react'

/** The bar over the panes asks the computer for its state, which the preview has none of. */
export function WindowWithTopBar({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className} style={{ height: '100vh', width: '100%' }}>
      {children}
    </div>
  )
}
