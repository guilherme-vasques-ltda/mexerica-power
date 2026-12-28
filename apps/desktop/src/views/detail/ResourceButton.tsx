import { ArrowUpRight } from 'lucide-react'

import type { DetailTarget } from './target'

/** Opens another resource from the one on screen, or shows its name when it cannot. */
export function ResourceButton({
  label,
  target,
  onNavigate,
}: {
  label: string
  target: DetailTarget
  onNavigate?: (target: DetailTarget) => void
}) {
  return (
    <button
      type="button"
      disabled={!onNavigate}
      onClick={() => onNavigate?.(target)}
      className="inline-flex items-center gap-1 font-mono text-primary disabled:text-secondary"
    >
      {label}
      {onNavigate && <ArrowUpRight className="h-3 w-3" />}
    </button>
  )
}
