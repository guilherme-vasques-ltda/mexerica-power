// A Mac's disk analysis as the server accepts it: areas by a closed list of ids, sizes and ages.
// Anything else a Desktop sends, such as a path or a name, is refused and never stored.
import { z } from 'zod'

export const DISK_AREA_NAMES = {
  xcodeBuilds: 'Xcode builds',
  xcodeDevices: 'Xcode device support files',
  goBuilds: 'Go build cache',
  npm: 'npm cache',
  pnpm: 'pnpm store',
  yarn: 'Yarn cache',
  bun: 'Bun cache',
  pip: 'pip cache',
  cargo: 'Cargo downloads',
  gradle: 'Gradle cache',
  maven: 'Maven downloads',
  goModules: 'Go modules',
  cocoapods: 'CocoaPods cache',
  homebrew: 'Homebrew downloads',
  playwright: 'Playwright browsers',
  otherCaches: 'Caches of other apps',
  downloads: 'Downloads folder',
  xcodeArchives: 'Xcode archives',
  capyWork: 'Capy work folders',
  codex: 'Codex data',
  claude: 'Claude Code data',
  simulators: 'iPhone and iPad simulators',
  androidEmulators: 'Android emulators',
  podman: 'Podman virtual machine',
  claudeMachine: 'Claude virtual machine',
  linuxMachines: 'Colima and Lima virtual machines',
  ollama: 'Ollama models',
  huggingface: 'Hugging Face models',
} as const

type AreaId = keyof typeof DISK_AREA_NAMES

const area = z.enum(Object.keys(DISK_AREA_NAMES) as [AreaId, ...AreaId[]])
const bytes = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER)

export const diskReport = z
  .object({
    scan: bytes,
    measured: z.number().int().nonnegative(),
    places: z.number().int().positive(),
    freeBytes: bytes,
    totalBytes: bytes,
    items: z
      .array(
        z
          .object({
            id: area,
            verdict: z.enum(['again', 'recent', 'ask']),
            bytes,
            idleDays: z.number().int().nonnegative().max(100_000),
            partial: z.boolean(),
          })
          .strict(),
      )
      .max(100),
    unread: z.array(area).max(100),
  })
  .strict()

export type DiskReport = z.infer<typeof diskReport>

export const isMeasured = (report: DiskReport) => report.measured >= report.places
