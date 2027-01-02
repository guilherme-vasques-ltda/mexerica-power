import type { ReactNode } from 'react'

/** A service's mark in the neutral square every account page uses, at the page or card size. */
export function LogoFrame({
  size,
  children,
}: {
  size: number
  children: (inner: number) => ReactNode
}) {
  return (
    <span
      className="flex flex-none items-center justify-center overflow-hidden rounded-lg border border-line-control/55 bg-surface"
      style={{ width: size, height: size }}
    >
      {children(Math.round(size * 0.6))}
    </span>
  )
}
