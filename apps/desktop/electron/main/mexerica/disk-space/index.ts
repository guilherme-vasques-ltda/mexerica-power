import { homedir } from 'node:os'

import { startScan } from './scan.ts'

import type { DiskReport, UnsentFolders } from '../../../../shared/mexerica/disk-space.ts'
import type { ReadyAreas } from './ready.ts'
import type { Scan } from './scan.ts'

/** How long one request waits before it answers with what is known so far. */
const STEP_MS = 5000
/** Nobody asked for this long: the window closed or the Bot was turned off, so it stops. */
const LEFT_MS = 2 * 60_000

type Start = (stop: () => boolean) => Promise<Scan>

/** One analysis at a time on this Mac. Each request goes on with it and answers what it has. */
export function diskAnalyzer(
  start: Start = (stop) => startScan(homedir(), { stop }),
  { stepMs = STEP_MS, leftMs = LEFT_MS } = {},
) {
  let current: { scan: Promise<Scan>; running: boolean; askedAt: number } | undefined

  const begin = () => {
    const next = { scan: undefined as unknown as Promise<Scan>, running: true, askedAt: Date.now() }

    next.scan = start(() => Date.now() - next.askedAt > leftMs)
    next.scan
      .then((scan) => scan.finished)
      .catch(() => {
        if (current === next) current = undefined
      })
      .finally(() => {
        next.running = false
      })

    return next
  }

  const analyze = async (wanted?: number): Promise<DiskReport> => {
    const left = current && Date.now() - current.askedAt > leftMs
    const known = current && !left ? await current.scan : undefined

    // Two requests at once both wait above; the first to go on starts it for both.
    if (!current || left || (known?.id !== wanted && !current.running)) current = begin()
    current.askedAt = Date.now()
    const scan = await current.scan

    await Promise.race([
      scan.finished,
      new Promise<void>((resolve) => {
        setTimeout(resolve, stepMs)
      }),
    ])

    return scan.report()
  }
  /** Empty when that analysis was not made by this app since it opened. */
  const unsentFolders = async (wanted: number): Promise<UnsentFolders> => {
    const scan = await current?.scan

    return scan?.id === wanted ? scan.unsentFolders() : {}
  }

  const ready = async (wanted: number): Promise<ReadyAreas> => {
    const scan = await current?.scan

    return scan?.id === wanted ? scan.ready() : {}
  }

  return Object.assign(analyze, { unsentFolders, ready })
}

export const analyzeDisk = diskAnalyzer()
