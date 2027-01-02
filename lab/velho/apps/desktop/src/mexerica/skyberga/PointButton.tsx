import { MousePointerClick } from 'lucide-react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

/** Point, in sight on the small bar too. */
export function PointButton({ onPoint }: { onPoint: () => void }) {
  return (
    <Button data-bar-point size="xs" variant="secondary" onClick={onPoint}>
      <MousePointerClick aria-hidden size={14} />
      {sky('Point|do')}
    </Button>
  )
}
