// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import { OutcomeMark } from './OutcomeMark'

import type { BarResult } from './bar-job.ts'

export function JobResults({ results }: { results: BarResult[] }) {
  return (
    <ul data-bar-results className="mt-0.5 max-h-64 space-y-0.5 overflow-y-auto">
      {results.map(({ text, outcome }) => (
        <li key={text} className="flex items-start gap-1 text-[12px] leading-4 text-secondary">
          <span className="flex h-4 shrink-0 items-center">
            <OutcomeMark outcome={outcome} size="size-3" />
          </span>
          <span className="min-w-0 break-words">{text}</span>
        </li>
      ))}
    </ul>
  )
}

export function CloseJob({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex justify-end px-2.5 pb-2">
      <Button data-bar-job-close variant="secondary" size="xs" onClick={onClose}>
        {sky('Got it')}
      </Button>
    </div>
  )
}
