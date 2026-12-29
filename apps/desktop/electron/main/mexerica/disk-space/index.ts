import { homedir } from 'node:os'

import { scanDisk } from './scan.ts'

import type { DiskReport } from '../../../../shared/mexerica/disk-space.ts'

let running: Promise<DiskReport> | undefined

/** This Mac's analysis. Asked again while one runs, both get the same answer. */
export function analyzeDisk(scan: () => Promise<DiskReport> = () => scanDisk(homedir())) {
  running ??= scan().finally(() => {
    running = undefined
  })

  return running
}
