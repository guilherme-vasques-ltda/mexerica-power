import { useState } from 'react'

import { t } from '../../i18n'

import type { CustomProviderAgent } from '../../api'
import type { ReactNode } from 'react'

/**
 * Claude Code and Codex sign in with their account or just a key; a custom address of their
 * own is for those who need it, behind Advanced. OpenCode has no other way in, so it shows.
 */
export function AdvancedAddress({
  provider,
  set,
  children,
}: {
  provider: CustomProviderAgent
  /** A custom address is already chosen: the form shows it. */
  set: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(set)

  if (provider === 'opencode' || open || set) return <>{children}</>

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="w-fit text-xs text-secondary hover:text-main hover:underline"
    >
      {t('Advanced: custom address')}
    </button>
  )
}
