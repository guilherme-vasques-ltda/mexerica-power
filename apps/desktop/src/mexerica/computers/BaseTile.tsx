import { Cloud } from 'lucide-react'

import { Leaf } from '../cloud-keys/marks'

export const BaseTile = () => (
  <span className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-secondary">
    <Cloud aria-hidden className="size-4" />
    <Leaf className="absolute -end-1 -top-1" />
  </span>
)
