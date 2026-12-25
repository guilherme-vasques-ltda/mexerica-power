import clsx from 'clsx'
import {
  BookOpen,
  DatabaseBackup,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  Image,
  Inbox,
  LockKeyhole,
  MessageCircle,
  Package,
  Play,
  Sheet,
} from 'lucide-react'

import names from '../../../../../packages/personal-areas/src/drive-folders.json'
import { t } from '../../i18n'
import { extension, fileKind } from '../files/fileKind'

import type { Row } from './listing'
import type { LucideIcon } from 'lucide-react'

// The place may have been created in a different language than this window.
const symbols = [FileText, Sheet, Image, Play, Inbox, Package]
const roots = new Map<string, LucideIcon>()

for (const language of Object.values(names)) {
  language.forEach((name, i) => roots.set(name.normalize('NFC').toLowerCase(), symbols[i]))
}
const bots = new Map<string, LucideIcon>([
  ['midias', Play],
  ['artifacts', Package],
  ['recebidos', Inbox],
  ['gerados', FileText],
  ['whatsapp', MessageCircle],
  ['conversas', MessageCircle],
  ['backups', DatabaseBackup],
  ['exportacoes', Package],
])

function FolderIcon({ emblem: Emblem, large }: { emblem?: LucideIcon; large: boolean }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center',
        large ? 'size-24' : 'size-8',
      )}
    >
      <Folder className="size-full fill-line-brand text-line-brand" strokeWidth={1} />
      <Folder
        className="absolute size-full fill-current text-primary/20 dark:text-inverse/30"
        strokeWidth={1}
      />
      <span className="absolute inset-x-[14%] top-[30%] h-1/3 -rotate-3 rounded bg-surface-sheet/70 dark:bg-line-brand/40" />
      <span className="absolute inset-x-[12%] top-[33%] h-1/3 rounded bg-surface-sheet dark:bg-line-brand/60" />
      <span
        className={clsx(
          'absolute inset-x-[5%] top-[38%] bottom-[11%] flex items-center justify-center bg-line-brand text-primary dark:text-inverse [html[data-mexerica-style=classic]_&]:text-inverse',
          large ? 'rounded-[10px]' : 'rounded',
        )}
      >
        {Emblem && (
          <Emblem
            strokeWidth={large ? 1.8 : 2}
            className={clsx('opacity-80', large ? 'size-7' : 'size-3')}
          />
        )}
      </span>
    </span>
  )
}

function fileSymbol(row: Row) {
  if (!row.file) return { Icon: row.wiki ? BookOpen : FileText, color: 'text-data-1' }
  const { contentType, name } = row.file
  const ext = extension(name)

  if (contentType.startsWith('image/') || /^(?:png|svg|jpe?g|webp|gif|heic|avif)$/u.test(ext))
    return { Icon: FileImage, color: 'text-data-1' }
  if (contentType.startsWith('video/') || /^(?:mp4|mov|webm|mkv)$/u.test(ext))
    return { Icon: FileVideo, color: 'text-secondary' }
  if (contentType.startsWith('audio/') || /^(?:mp3|m4a|wav|ogg|flac)$/u.test(ext))
    return { Icon: FileAudio, color: 'text-secondary' }

  return fileKind(name)
}

export function DriveIcon({ row, large = false }: { row: Row; large?: boolean }) {
  if (!row.doc && !row.file) {
    const emblem = row.bot ? bots.get(row.name) : roots.get(row.name.normalize('NFC').toLowerCase())

    return (
      <span className="relative inline-flex shrink-0">
        <FolderIcon emblem={row.folder ? undefined : emblem} large={large} />
        {row.locked && (
          <span
            role="img"
            aria-label={t('Locked folder')}
            title={t('Locked folder')}
            className={clsx(
              'absolute bottom-0 end-0 flex items-center justify-center rounded-full bg-surface-sheet text-secondary shadow-sm',
              large ? 'size-6' : 'size-3.5',
            )}
          >
            <LockKeyhole aria-hidden className={large ? 'size-3.5' : 'size-2.5'} />
          </span>
        )}
      </span>
    )
  }
  const { Icon, color } = fileSymbol(row)

  return (
    <Icon
      aria-hidden
      strokeWidth={1.5}
      className={clsx('shrink-0', color, large ? 'size-16' : 'mx-1 size-6')}
    />
  )
}
