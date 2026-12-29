import { locale, t } from '../../i18n/index.ts'

import type {
  DiskAreaId,
  DiskItem,
  DiskReport,
  DiskVerdict,
} from '../../../shared/mexerica/disk-space.ts'

const cache = (name: string) => t('{name} cache', { name })
const data = (name: string) => t('{name} work and history', { name })
const machine = (name: string) => t('{name} virtual machine', { name })
const models = (name: string) => t('AI models from {name}', { name })

const AREAS: Record<DiskAreaId, () => string> = {
  xcodeBuilds: () => t('Xcode builds'),
  xcodeDevices: () => t('Xcode files for connected devices'),
  goBuilds: () => cache('Go'),
  npm: () => cache('npm'),
  pnpm: () => cache('pnpm'),
  yarn: () => cache('Yarn'),
  bun: () => cache('Bun'),
  pip: () => cache('pip'),
  cargo: () => cache('Cargo'),
  gradle: () => cache('Gradle'),
  maven: () => cache('Maven'),
  goModules: () => cache('Go modules'),
  cocoapods: () => cache('CocoaPods'),
  homebrew: () => cache('Homebrew'),
  playwright: () => cache('Playwright'),
  otherCaches: () => t('Caches of other apps'),
  downloads: () => t('Downloads'),
  xcodeArchives: () => t('Apps archived in Xcode'),
  capyWork: () => data('Capy'),
  codex: () => data('Codex'),
  claude: () => data('Claude Code'),
  simulators: () => t('iPhone and iPad simulators'),
  androidEmulators: () => t('Android emulators'),
  podman: () => machine('Podman'),
  claudeMachine: () => machine('Claude'),
  linuxMachines: () => machine('Colima/Lima'),
  ollama: () => models('Ollama'),
  huggingface: () => models('Hugging Face'),
}

const VERDICTS: Record<DiskVerdict, { title: () => string; why: () => string }> = {
  again: {
    title: () => t('Can be made again'),
    why: () => t('Tools download or build this again when they need it.'),
  },
  recent: {
    title: () => t('In use lately'),
    why: () => t('This can be made again too, but something changed in the last days.'),
  },
  ask: {
    title: () => t('Only you can decide'),
    why: () => t('There may be something here that exists nowhere else.'),
  },
}

const GB = 1024 ** 3
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
const moment = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

const gigabytes = (bytes: number) => t('{size} GB', { size: number.format(bytes / GB) })

function age(days: number) {
  if (days === 0) return t('Changed today')
  if (days === 1) return t('Changed yesterday')

  return t('Days without changes: {count}', { count: number.format(days) })
}

export const maintenanceText = {
  name: () => t('Maintenance Bot'),
  see: () => t('See space'),
  intro: () =>
    t('It looks at sizes and dates on this Mac and removes nothing. File names stay on the Mac.'),
  area: (id: DiskAreaId) => AREAS[id](),
  verdict: (verdict: DiskVerdict) => VERDICTS[verdict].title(),
  why: (verdict: DiskVerdict) => VERDICTS[verdict].why(),
  age: (item: DiskItem) => (item.partial ? t('Not measured to the end') : age(item.idleDays)),
  gain: (item: DiskItem) =>
    item.partial
      ? t('{size} or more', { size: gigabytes(item.bytes) })
      : t('up to {size}', { size: gigabytes(item.bytes) }),
  free: (free: number, total: number) =>
    t('{free} free of {total}', { free: gigabytes(free), total: gigabytes(total) }),
  measuring: (name: string) =>
    t('Looking at the space on {name}. It can take a few minutes.', { name }),
  progress: ({ measured, places }: DiskReport) =>
    t('Places measured: {done} of {total}', {
      done: number.format(measured),
      total: number.format(places),
    }),
  empty: () => t('Nothing large was found in the places it knows.'),
  unread: (names: string) => t('macOS did not let it read: {names}', { names }),
  again: () => t('Look again'),
  history: () => t('What it did'),
  asked: (askedBy: 'person' | 'berga') =>
    askedBy === 'berga' ? t('Asked by Berga') : t('Asked by you'),
  when: (at: string) => moment.format(new Date(at)),
  toggle: () => t('Maintenance Bot on'),
  toggleHint: () => t('It sleeps until you or Berga call it.'),
  off: () => t('The Maintenance Bot is off. Turn it on to see what takes space.'),
  loadFailed: () => t('Could not load. Try again.'),
  saveFailed: () => t('Could not change this setting'),
  retry: () => t('Try again'),
  close: () => t('Close'),
}

/** What to say when an analysis fails, by the server's code. */
export function failureText(code: string | undefined, name: string): string {
  switch (code ?? '') {
    case 'maintenance_offline':
      return t('{name} is not connected. Open Mexerica on it and try again.', { name })
    case 'maintenance_update':
      return t('Update Mexerica on {name} to see its space.', { name })
    case 'device_not_found':
      return t('Only your own Mac, signed in to your account, can be looked at.')
    case 'maintenance_off':
      return maintenanceText.off()
    default:
      return t('Could not finish looking at {name}. Try again.', { name })
  }
}
