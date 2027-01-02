// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { File, FileArchive, FileCode, FileSpreadsheet, FileText } from 'lucide-react'

import type { LucideIcon } from 'lucide-react'

export function extension(fileName: string): string {
  const dot = fileName.lastIndexOf('.')

  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

const KINDS: { exts: string[]; Icon: LucideIcon; color: string }[] = [
  {
    exts: ['zip', 'tar', 'gz', 'tgz', '7z', 'rar'],
    Icon: FileArchive,
    color: 'text-status-warning',
  },
  { exts: ['pdf'], Icon: FileText, color: 'text-status-danger' },
  {
    exts: ['xlsx', 'xls', 'csv', 'tsv', 'numbers'],
    Icon: FileSpreadsheet,
    color: 'text-status-success',
  },
  { exts: ['md', 'txt', 'doc', 'docx', 'rtf'], Icon: FileText, color: 'text-data-1' },
  {
    exts: [
      'ts',
      'tsx',
      'js',
      'jsx',
      'py',
      'go',
      'rs',
      'sh',
      'json',
      'yaml',
      'yml',
      'toml',
      'sql',
      'html',
      'css',
    ],
    Icon: FileCode,
    color: 'text-secondary',
  },
]

export function fileKind(fileName: string): { Icon: LucideIcon; color: string } {
  const ext = extension(fileName)

  return KINDS.find((k) => k.exts.includes(ext)) ?? { Icon: File, color: 'text-tertiary' }
}
