import { Check, Copy } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false)

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => {
            setDone(true)
            window.setTimeout(() => setDone(false), 2000)
          },
          (error: unknown) => toast.apiError(t('Could not copy'), error),
        )
      }
    >
      {done ? (
        <Check className="size-3.5" aria-hidden />
      ) : (
        <Copy className="size-3.5" aria-hidden />
      )}
      {done ? t('Copied') : label}
    </Button>
  )
}

export function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[12px] font-medium text-secondary"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">{children}</div>
    </li>
  )
}
