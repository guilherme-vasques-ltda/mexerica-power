import type { DiskAreaId } from '../../../../shared/mexerica/disk-space.ts'

type AreaPlace = {
  paths: string[]
  /** What is counted one by one inside it, matched against the path below the home. */
  chats?: RegExp
  /** The same for project folders, where Git is asked for work that was not sent. */
  folders?: RegExp
}

/** Where each area is, below the person's home. An area inside another is counted only as itself. */
export const AREA_PATHS: Record<DiskAreaId, AreaPlace> = {
  xcodeBuilds: { paths: ['Library/Developer/Xcode/DerivedData'] },
  xcodeDevices: { paths: ['Library/Developer/Xcode/iOS DeviceSupport'] },
  goBuilds: { paths: ['Library/Caches/go-build'] },
  npm: { paths: ['.npm/_cacache', '.npm/_npx'] },
  pnpm: { paths: ['Library/pnpm/store', 'Library/Caches/pnpm'] },
  yarn: { paths: ['Library/Caches/Yarn', '.yarn/berry/cache'] },
  bun: { paths: ['.bun/install/cache'] },
  pip: { paths: ['Library/Caches/pip'] },
  cargo: { paths: ['.cargo/registry'] },
  gradle: { paths: ['.gradle/caches'] },
  maven: { paths: ['.m2/repository'] },
  goModules: { paths: ['go/pkg/mod'] },
  cocoapods: { paths: ['Library/Caches/CocoaPods'] },
  homebrew: { paths: ['Library/Caches/Homebrew'] },
  playwright: { paths: ['Library/Caches/ms-playwright'] },
  otherCaches: { paths: ['Library/Caches'] },
  downloads: { paths: ['Downloads'] },
  xcodeArchives: { paths: ['Library/Developer/Xcode/Archives'] },
  capyWorktrees: { paths: ['.capy/worktrees'], folders: /^\.capy\/worktrees\/[^/]+$/u },
  capyWork: { paths: ['.capy/work'], folders: /^\.capy\/work\/[^/]+$/u },
  capy: { paths: ['.capy'] },
  codexChats: {
    paths: ['.codex/sessions', '.codex/archived_sessions'],
    chats: /\.jsonl(?:\.zst)?$/u,
  },
  codexWorktrees: { paths: ['.codex/worktrees'], folders: /^\.codex\/worktrees\/[^/]+$/u },
  codex: { paths: ['.codex', 'Library/Application Support/Codex'] },
  claudeChats: {
    paths: ['.claude/projects'],
    chats: /^\.claude\/projects\/[^/]+\/[^/]+\.jsonl$/u,
  },
  claudeWorktrees: { paths: ['.claude/worktrees'], folders: /^\.claude\/worktrees\/[^/]+$/u },
  claude: { paths: ['.claude', 'Library/Application Support/Claude'] },
  cursorChats: {
    paths: ['.cursor/acp-sessions', '.cursor/chats', '.cursor/projects'],
    chats:
      /^\.cursor\/(?:acp-sessions\/[^/]+|chats\/[^/]+\/[^/]+|projects\/[^/]+\/agent-transcripts\/[^/]+)$/u,
  },
  cursorWorktrees: { paths: ['.cursor/worktrees'], folders: /^\.cursor\/worktrees\/[^/]+$/u },
  cursor: { paths: ['.cursor', 'Library/Application Support/Cursor'] },
  // Devin keeps every chat in one database, so they have a size and no count.
  devinChats: {
    paths: ['sessions.db', 'sessions.db-wal', 'sessions.db-shm'].map(
      (name) => `.local/share/devin/cli/${name}`,
    ),
  },
  devin: { paths: ['.local/share/devin', 'Library/Application Support/Devin'] },
  simulators: { paths: ['Library/Developer/CoreSimulator/Devices'] },
  androidEmulators: { paths: ['.android/avd'] },
  podman: { paths: ['.local/share/containers/podman/machine'] },
  claudeMachine: { paths: ['Library/Application Support/Claude/vm_bundles'] },
  linuxMachines: { paths: ['.colima', '.lima'] },
  ollama: { paths: ['.ollama/models'] },
  huggingface: { paths: ['.cache/huggingface'] },
}
