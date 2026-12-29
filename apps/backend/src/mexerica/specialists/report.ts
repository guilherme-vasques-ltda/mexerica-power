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
  capyWorktrees: 'Capy project copies',
  capyWork: 'Capy work folders',
  capy: 'Other Capy files',
  codexChats: 'Codex chats',
  codexWorktrees: 'Codex project copies',
  codex: 'Other Codex files',
  claudeChats: 'Claude Code chats',
  claudeWorktrees: 'Claude Code project copies',
  claude: 'Other Claude files',
  cursorChats: 'Cursor chats',
  cursorWorktrees: 'Cursor project copies',
  cursor: 'Other Cursor files',
  devinChats: 'Devin chats',
  devin: 'Other Devin files',
  simulators: 'iPhone and iPad simulators',
  androidEmulators: 'Android emulators',
  podman: 'Podman virtual machine',
  claudeMachine: 'Claude virtual machine',
  linuxMachines: 'Colima and Lima virtual machines',
  ollama: 'Ollama models',
  huggingface: 'Hugging Face models',
} as const

type AreaId = keyof typeof DISK_AREA_NAMES

const MACHINES = new Set<AreaId>([
  'simulators',
  'androidEmulators',
  'podman',
  'claudeMachine',
  'linuxMachines',
])
const MODELS = new Set<AreaId>(['ollama', 'huggingface'])

/** What the person would lose if an area went, so Berga answers "can I remove this?" from facts. */
export const IF_REMOVED = {
  again: 'Nothing is lost. Tools download or build it again, so the next use is slower.',
  models: 'The models are downloaded again on the next use, which can be large.',
  caches: 'Most apps make it again, but some keep offline data there. Quit the app first.',
  machines: 'Everything inside that virtual machine or simulator is lost.',
  files: 'It may hold files, chats or work that exist nowhere else.',
} as const

export function ifRemovedOf(id: AreaId, verdict: DiskReport['items'][number]['verdict']) {
  if (verdict !== 'ask') return 'again'
  if (id === 'otherCaches') return 'caches'
  if (MODELS.has(id)) return 'models'

  return MACHINES.has(id) ? 'machines' : 'files'
}

const area = z.enum(Object.keys(DISK_AREA_NAMES) as [AreaId, ...AreaId[]])
const count = z.number().int().nonnegative()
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
            parts: z
              .object({
                total: count,
                idle: count,
                outside: count.optional(),
                unsent: count.optional(),
                unsure: count.optional(),
              })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .max(100),
    unread: z.array(area).max(100),
  })
  .strict()

export type DiskReport = z.infer<typeof diskReport>

/** What the person approved removing on their Mac and what came of each area; never a path. */
export const diskCleanup = z
  .object({
    freeBefore: bytes,
    freeAfter: bytes,
    items: z
      .array(
        z
          .object({
            id: area,
            result: z.enum(['removed', 'partly', 'open', 'changed', 'unknown', 'failed']),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()

export type DiskCleanup = z.infer<typeof diskCleanup>

export const isMeasured = (report: DiskReport) => report.measured >= report.places
