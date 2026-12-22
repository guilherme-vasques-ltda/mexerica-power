export const ZIP_LIMITS = {
  bytes: 25 * 1024 * 1024,
  /** Files named in the list, and files opened. */
  listed: 200,
  read: 50,
  nameChars: 200,
  /** One file, and all of them together, once opened. */
  fileBytes: 10 * 1024 * 1024,
  expandedBytes: 50 * 1024 * 1024,
  pdfPages: 50,
  /** Text given of one file, and of all of them together. */
  fileChars: 8_000,
  chars: 20_000,
  /** After this no other file is opened; the process ends at `wallMs`. */
  readMs: 5_000,
  wallMs: 10_000,
  cpuSeconds: 10,
  memoryKb: 600_000,
} as const

export type ZipFile = {
  name: string
  size: number
  state: 'read' | 'partial' | 'unsafe' | 'locked' | 'zip' | 'large' | 'skipped' | 'unreadable'
  text?: string
}

export type ZipContents = { files: ZipFile[]; total: number }
