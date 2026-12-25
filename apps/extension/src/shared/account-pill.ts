// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { StoredAuth } from './storage'

function initialsOf(auth: StoredAuth): string {
  const source = auth.user.name?.trim() || auth.user.email
  const parts = source.split(/[\s@._-]+/).filter(Boolean)

  return ((parts[0]?.[0] ?? 'M') + (parts[1]?.[0] ?? '')).toUpperCase()
}

/** The signed-in person's initials and name, over `emailText`. */
export function createAccountPill(auth: StoredAuth, emailText: string): HTMLElement {
  const pill = document.createElement('div')

  pill.className = 'ob-account-pill'
  const avatar = document.createElement('span')

  avatar.className = 'ob-avatar'
  avatar.textContent = initialsOf(auth)
  const meta = document.createElement('div')

  meta.className = 'ob-account-meta'
  const nameEl = document.createElement('div')

  nameEl.className = 'ob-account-name'
  nameEl.textContent = auth.user.name || auth.user.email
  const emailEl = document.createElement('div')

  emailEl.className = 'ob-account-email'
  emailEl.textContent = emailText
  meta.append(nameEl, emailEl)
  pill.append(avatar, meta)

  return pill
}
