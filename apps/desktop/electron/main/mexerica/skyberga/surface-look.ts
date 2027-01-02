// The ways to look at the window in front: at once, without holding the process, or watched.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { BROWSER_APPS } from '../../../mexerica/own-desktop.ts'
import { isBounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { readFocus } from './confirm-policy.ts'
import type { AxFacts } from './confirm-policy.ts'
import { isSurfaceIdentity } from './safety-gate.ts'
import type { Surface, WindowAddress } from './safety-gate.ts'
import { createSurfaceWatch } from './surface-watch.ts'
import { createSurfaceProbe, isProbed } from './surface-probe.ts'
import { surfaceNow } from './surface-now.ts'

export type Sample = Surface & {
  windowFrame: Electron.Rectangle
  startTime: string
  /** The helper's numbers for the page of the tab in front, for steps. */
  stepTab?: string
  /** Whether the page in front is at the address the question named. */
  atAddress?: boolean
  /** Whether that page loaded after the address was opened. */
  newPage?: boolean
}
/** Asks for the pages of a browser window too. */
const PAGES = ['--pages', BROWSER_APPS.map(({ source }) => source).join('|')]

/** What the helper said about a window, or null when it is not a whole answer. */
function sampleOf(value: Sample): Sample | null {
  if (
    !isSurfaceIdentity(value) ||
    !isBounds(value.windowFrame) ||
    !value.appName ||
    !value.bundleId ||
    typeof value.focused !== 'boolean' ||
    typeof value.windowTitle !== 'string' ||
    typeof value.startTime !== 'string'
  )
    return null

  const { tab, stepTab, atAddress, newPage, pageTakesExecution, noteApp, ...sample } = value

  return {
    ...sample,
    ...(typeof tab === 'string' && { tab }),
    ...(typeof stepTab === 'string' && { stepTab }),
    ...(typeof atAddress === 'boolean' && { atAddress }),
    ...(typeof newPage === 'boolean' && { newPage }),
    ...(typeof pageTakesExecution === 'boolean' && { pageTakesExecution }),
    ...(noteApp === true && { noteApp }),
    category: 'ordinary',
  }
}

export function readSurface(
  executable: string,
  target?: WindowAddress | string,
  withPages = false,
): Sample | null {
  const window =
    typeof target === 'string'
      ? ['--app', target]
      : target
        ? [String(target.appPid), String(target.windowId)]
        : []
  const pages = withPages ? PAGES : []

  try {
    const value = JSON.parse(
      execFileSync(executable, ['--surface', ...window, ...pages], {
        encoding: 'utf8',
        timeout: withPages ? 500 : 250,
        maxBuffer: 16384,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    ) as Sample

    return sampleOf(value)
  } catch {
    return null
  }
}

/** The same answer as `readSurface`, from a helper that is on already. */
export function quickSurface(executable: string) {
  const { ask, close } = surfaceNow(executable, ['--probe-surface', ...PAGES])

  return {
    read: (target?: WindowAddress): Sample | null => {
      const sample = sampleOf((ask(target) ?? {}) as Sample)

      if (!sample) return readSurface(executable, target, true)
      // The tab is told apart by the helper of the steps, which has numbers of its own.
      const { tab: _tab, stepTab: _stepTab, ...window } = sample

      return window
    },
    close,
  }
}

/** On a slow Mac an answer may take more than 250 ms, and without one the key is refused. */
const FOCUS_MS = 600

/**
 * The control that takes the next key in the window in front, decoded for the fixed lock. With
 * `behind`, the window may be covered by another one.
 */
export const focusReader =
  (executable: string) =>
  ({ appPid, windowId }: WindowAddress, behind = false): AxFacts | null => {
    const window = [String(appPid), String(windowId), ...(behind ? ['--behind'] : [])]

    try {
      return readFocus(
        execFileSync(executable, ['--focus', ...window], {
          encoding: 'utf8',
          timeout: FOCUS_MS,
          maxBuffer: 16384,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      )
    } catch {
      return null
    }
  }

/**
 * Every rule checked right before a write asks for the window again. On Windows and X11 each look starts a
 * program, so the looks of one uninterrupted run of code share the first: nothing waits in between.
 */
export function sharedLook(
  executable: string,
  read = (target?: WindowAddress) => readSurface(executable, target, true),
) {
  if (process.platform === 'darwin') return read
  const seen = new Map<string, Sample>()

  return (target?: WindowAddress) => {
    const key = target ? `${target.appPid}:${target.windowId}` : ''
    const sample = seen.get(key) ?? read(target)

    if (!seen.size) queueMicrotask(() => seen.clear())
    if (sample) seen.set(key, sample)

    return sample
  }
}

/** The same fresh look at the window in front, without holding the process. */
export async function lookAtSurface(executable: string): Promise<Sample | null> {
  try {
    const { stdout } = await promisify(execFile)(executable, ['--surface', ...PAGES], {
      encoding: 'utf8',
      timeout: 500,
      maxBuffer: 16384,
    })

    return sampleOf(JSON.parse(stdout) as Sample)
  } catch {
    return null
  }
}

/** The window in front, watched by a helper of its own, for a look that must not wait. */
export function watchSurface(executable: string) {
  return createSurfaceWatch({
    launch: () =>
      spawn(executable, ['--watch-surface', ...PAGES], { stdio: ['ignore', 'pipe', 'ignore'] }),
    parse: (value) => sampleOf(value as Sample),
    first: () => readSurface(executable, undefined, true),
    look: () => lookAtSurface(executable),
  })
}

export function probeSurface(executable: string) {
  return createSurfaceProbe({
    launch: () =>
      spawn(executable, ['--probe-surface', ...PAGES], { stdio: ['pipe', 'pipe', 'ignore'] }),
    parse: (value) => sampleOf(value as Sample),
  })
}

/** The window a step acts on: the one in front, or in the background its own. */
export function stepWindow(
  { grant, target }: { grant: SkybergaGrant; target: WindowAddress },
  probe: ReturnType<typeof probeSurface>,
  surface: (target?: WindowAddress) => Sample | null,
  signal: AbortSignal,
) {
  const own = grant.mode === 'background' ? target : undefined

  if (isProbed(grant.mode)) return probe.read(signal, own)
  const seen = surface(own)

  // Only the helper that stays on numbers the tabs, and a press behind has to know which one it is.
  return own && seen?.pages ? probe.read(signal, own) : seen
}

export function desktopSurfaces(
  driver: {
    surface: (target?: WindowAddress) => Sample | null
    probe: (signal: AbortSignal, target?: WindowAddress) => Promise<Sample | null>
  },
  access: (kind: 'screen' | 'apps') => boolean,
  acting: () => boolean,
  excluded: (id: number) => boolean,
) {
  const visible = (sample: Sample | null) =>
    access('screen') && sample && !excluded(sample.windowId) ? sample : null
  const sightSurface = (target?: WindowAddress) =>
    access('screen') ? visible(driver.surface(target)) : null
  const openAllowed = () => access('screen') && access('apps')
  const sight = async (signal: AbortSignal, target?: WindowAddress) => {
    const sample = access('screen') ? await driver.probe(signal, target) : null

    return signal.aborted ? null : visible(sample)
  }

  return {
    visible,
    sightSurface,
    openAllowed,
    surface: (target?: WindowAddress) =>
      acting() && !access('apps') ? null : sightSurface(target),
    /** The window in front for seeing only, without holding the process. */
    sight,
    /** What `surface` tells of the window in front, without holding the process. */
    lookInFront: async (signal: AbortSignal) => {
      const sample = await sight(signal)

      return acting() && !access('apps') ? null : sample
    },
    async probe(signal: AbortSignal, target?: WindowAddress) {
      if (signal.aborted || !openAllowed()) return null
      const sample = await driver.probe(signal, target)

      return !signal.aborted && access('apps') ? visible(sample) : null
    },
  }
}
