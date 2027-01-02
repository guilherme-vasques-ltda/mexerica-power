import { Button } from '../../components/ui/button'

import { waText } from './texts'

/** A read that failed, apart from "not offered": says so and lets the owner read again. */
export function ReadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs text-secondary">
      <span>{text}</span>
      <Button size="sm" variant="ghost" onClick={onRetry}>
        {waText.retry()}
      </Button>
    </div>
  )
}
