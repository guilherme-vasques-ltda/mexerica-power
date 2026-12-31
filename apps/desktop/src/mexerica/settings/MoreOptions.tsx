import { ChevronDown } from 'lucide-react'
import { useContext, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { completeSettings, OptionsShown } from './settings-mode'

import type { ReactNode } from 'react'

/** The options most people never touch: open in the Complete mode, one click away in the Simple. */
export function MoreOptions({ children }: { children: ReactNode }) {
  const full = completeSettings.use()
  const shown = useContext(OptionsShown)
  const [open, setOpen] = useState(false)

  if (full || shown) return <>{children}</>
  if (open)
    return (
      <div tabIndex={-1} className="outline-none" ref={focusFirst}>
        {children}
      </div>
    )

  return (
    <Button size="sm" variant="ghost" className="mt-6" onClick={() => setOpen(true)}>
      <ChevronDown aria-hidden className="size-4 text-action-primary" />
      {t('Show more options')}
    </Button>
  )
}

// The button that had the focus is gone: what it opened takes it.
function focusFirst(node: HTMLDivElement | null) {
  node?.focus({ preventScroll: true })
}
