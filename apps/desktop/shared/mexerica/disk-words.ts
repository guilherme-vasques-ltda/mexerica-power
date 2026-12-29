// The names of the places on a Mac and how a size reads, for the window and for the system's dialog.
import type { DiskAreaId } from './disk-space.ts'

const MB = 1024 ** 2
const GB = 1024 ** 3

type Translate = (text: string, vars?: Record<string, string | number>) => string

export function diskWords(t: Translate, locale: string) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const cache = (name: string) => t('{name} cache', { name })
  const chats = (name: string) => t('{name} chats', { name })
  const copies = (name: string) => t('{name} project copies', { name })
  const rest = (name: string) => t('Other {name} files', { name })
  const machine = (name: string) => t('{name} virtual machine', { name })
  const models = (name: string) => t('AI models from {name}', { name })

  const areas: Record<DiskAreaId, () => string> = {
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
    capyWorktrees: () => copies('Capy'),
    capyWork: () => t('{name} work folders', { name: 'Capy' }),
    capy: () => rest('Capy'),
    codexChats: () => chats('Codex'),
    codexWorktrees: () => copies('Codex'),
    codex: () => rest('Codex'),
    claudeChats: () => chats('Claude Code'),
    claudeWorktrees: () => copies('Claude Code'),
    claude: () => rest('Claude'),
    cursorChats: () => chats('Cursor'),
    cursorWorktrees: () => copies('Cursor'),
    cursor: () => rest('Cursor'),
    devinChats: () => chats('Devin'),
    devin: () => rest('Devin'),
    simulators: () => t('iPhone and iPad simulators'),
    androidEmulators: () => t('Android emulators'),
    podman: () => machine('Podman'),
    claudeMachine: () => machine('Claude'),
    linuxMachines: () => machine('Colima/Lima'),
    ollama: () => models('Ollama'),
    huggingface: () => models('Hugging Face'),
  }
  const sizeOf = (bytes: number) =>
    bytes < GB / 10
      ? t('{size} MB', { size: number.format(Math.round(bytes / MB)) })
      : t('{size} GB', { size: number.format(bytes / GB) })

  return { areas, sizeOf }
}
