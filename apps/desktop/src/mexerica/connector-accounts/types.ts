import type { ReactNode } from 'react'

/** A Bot of the person's own, as the accounts page lists it. */
export type OwnBot = {
  sessionId: string
  title: string
  avatar?: string
  avatarBackground?: string
}

/** One action a Bot may be given on its own, shown as a checkbox beside its switch. */
export type BotVerb = {
  value: string
  label: string
  checked: boolean
  onChange: (on: boolean) => void
}

/**
 * What one Bot may do with one account. `allowed` null means nothing was chosen yet. When the
 * account tells its actions apart, `level` offers how far an allowed Bot goes.
 */
export type BotAccess = {
  allowed: boolean | null
  disabled?: boolean
  /** The Bot is allowed here, but the service is not running, so nothing is used yet. */
  waiting?: boolean
  onToggle: (on: boolean) => void
  level?: {
    value: string | null
    choices: { value: string; label: string }[]
    /** The chosen actions in words, when they were picked one by one. */
    summary?: string
    onChange: (value: string) => void
  }
  /** The account shows every action as its own checkbox while the Bot is allowed. */
  verbs?: BotVerb[]
}

/** Whether the Bots made later get an account, for the services that keep it on the account. */
export type NewBots = {
  on: boolean
  disabled?: boolean
  /** The last change is being saved: another press waits, and focus stays. */
  saving?: boolean
  onChange: (on: boolean) => void
}

/** One account of a service, as the page shows it. */
export type AccountView = {
  key: string
  name: string
  /** The account at the service (an email, a login), when it differs from the name. */
  detail?: string | null
  /** A second line under the detail, such as how a personal account is used. */
  detailNote?: string
  status: { text: string; attention?: boolean }
  rename?: { defaultName?: string; maxLength?: number; onSave: (label: string) => Promise<unknown> }
  /** More buttons beside Rename and Disconnect (sign in again, share). */
  actions?: ReactNode
  disconnect?: { disabled?: boolean; onClick: () => void }
  /** Per Bot access; absent with `note`, when the server cannot tell Bots apart for it. */
  access?: (bot: OwnBot) => BotAccess | null
  /** Shown under the per Bot list. */
  newBots?: NewBots
  note?: string
  /** Its own section on which Bots use it, in the place of the plain per Bot list. */
  bots?: ReactNode
  /** What else belongs to the account (its calendars). */
  extra?: ReactNode
}
