import { locale, t } from '../../i18n'

import { formatSize } from './contract'

import type { BotFolder } from './contract'

export const size = (bytes: number) => formatSize(bytes, locale)

export function folderLabel(folder: string): string {
  switch (folder as BotFolder) {
    case 'midias':
      return t('Media')
    case 'artifacts':
      return t('Artifacts')
    case 'recebidos':
      return t('Received')
    case 'gerados':
      return t('Generated')
    case 'whatsapp':
      return t('WhatsApp')
    case 'conversas':
      return t('Conversations')
    case 'backups':
      return t('Backups')
    case 'exportacoes':
      return t('Exports')
    default:
      return folder
  }
}

/** A folder as a person reads it: "Generated / reports". */
export function folderPath(folder: string): string {
  const [root = '', ...rest] = folder.split('/')

  return [folderLabel(root), ...rest].join(' / ')
}

export function shortDate(iso: string): string {
  const date = new Date(iso)

  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale)
}

export function fileCount(count: number): string {
  return count === 1 ? t('1 file') : t('{count} files', { count })
}
