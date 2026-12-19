import { BookOpen, ClipboardList, Eye, FileText, ListChecks } from 'lucide-react'

import { locale, t } from '../../../i18n'
import { memberDisplayName } from '../../../lib/bindingAccess'
import { removedPersonName } from '../../removed-person/removedPerson'

import { DELIVERABLE_KINDS, DELIVERABLE_STATUSES } from './contract'

import type { DeliverableKind, DeliverableSource, DeliverableStatus } from './contract'
import type { TeamMember } from '../../../types/team'
import type { LucideIcon } from 'lucide-react'

export const KIND_ICONS: Record<DeliverableKind, LucideIcon> = {
  spec: FileText,
  plan: ClipboardList,
  task: ListChecks,
  review: Eye,
  walkthrough: BookOpen,
  file: FileText,
}

export function kindLabel(kind: DeliverableKind): string {
  switch (kind) {
    case 'spec':
      return t('Specification')
    case 'plan':
      return t('Plan')
    case 'task':
      return t('Task')
    case 'review':
      return t('Review|deliverable')
    case 'walkthrough':
      return t('Walkthrough')
    case 'file':
      return t('File/Page')
  }
}

export function statusLabel(status: DeliverableStatus): string {
  switch (status) {
    case 'todo':
      return t('To do')
    case 'in_progress':
      return t('Doing')
    case 'done':
      return t('Done|deliverable')
  }
}

export const kindOptions = () =>
  DELIVERABLE_KINDS.map((value) => ({ value, label: kindLabel(value) }))

export const statusOptions = () =>
  DELIVERABLE_STATUSES.map((value) => ({ value, label: statusLabel(value) }))

export const folderLabel = (folder: string) => folder || t('No folder')

export function authorName(
  source: DeliverableSource,
  currentUserId: string,
  members: TeamMember[],
): string {
  if (source.by === 'bot') return t('Bot')
  if (source.userId === currentUserId) return t('You')
  const member = members.find((item) => item.id === source.userId)

  if (!member) return t('Someone')
  if (member.removedAt) return removedPersonName()

  return memberDisplayName(member) || t('Someone')
}

export function updatedLabel(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return ''
  const formatted = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)

  return t('Updated {date}', { date: formatted })
}
