// The kinds of information the Vault groups its list by. Every entry type has one place here.
import { FileText, KeyRound, LockKeyhole, StickyNote, UserRound } from 'lucide-react'

import { t } from '../../i18n'

import type { EntryType } from './contract'
import type { LucideIcon } from 'lucide-react'

export type Category = 'password' | 'key' | 'document' | 'personal' | 'note'

export const CATEGORIES: readonly Category[] = ['password', 'key', 'document', 'personal', 'note']

export const CATEGORY_OF: Record<EntryType, Category> = {
  site: 'password',
  login: 'password',
  api_key: 'key',
  document: 'document',
  identity: 'personal',
  note: 'note',
}

export const CATEGORY_ICON: Record<Category, LucideIcon> = {
  password: LockKeyhole,
  key: KeyRound,
  document: FileText,
  personal: UserRound,
  note: StickyNote,
}

export function categoryLabel(category: Category): string {
  switch (category) {
    case 'password':
      return t('Passwords')
    case 'key':
      return t('Access keys')
    case 'document':
      return t('Documents')
    case 'personal':
      return t('Personal data')
    case 'note':
      return t('Notes')
  }
}

/** What goes in it, in the words of someone choosing where to save. */
export function categoryHint(category: Category): string {
  switch (category) {
    case 'password':
      return t('For a website, an app or a device')
    case 'key':
      return t('OpenAI, GitHub and other services')
    case 'document':
      return t('A PDF or photo, with its expiry date')
    case 'personal':
      return t('Name, address and phone')
    case 'note':
      return t('Any private text')
  }
}
