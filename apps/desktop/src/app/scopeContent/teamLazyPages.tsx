import { lazyView } from '../../components/lazyView'

export const fallback = <div className="h-full min-w-0 flex-1" />

export const LazyTeamHomeView = lazyView(
  () => import('../../views/TeamHomeView').then((m) => m.TeamHomeView),
  fallback,
)
export const LazyArchitectureView = lazyView(
  () => import('../../views/ArchitectureView').then((m) => m.ArchitectureView),
  fallback,
)
export const LazyDesignsView = lazyView(
  () => import('../../views/DesignsView').then((m) => m.DesignsView),
  fallback,
)
export const LazyTerminalView = lazyView(
  () => import('../../views/TerminalView').then((m) => m.TerminalView),
  fallback,
)
export const LazyAuditLogView = lazyView(
  () => import('../../views/AuditLogView').then((m) => m.AuditLogView),
  fallback,
)
export const LazyDesktopView = lazyView(
  () => import('../../views/DesktopView').then((m) => m.DesktopView),
  fallback,
)
export const LazyArtifactView = lazyView(
  () => import('../../views/ArtifactView').then((m) => m.ArtifactView),
  fallback,
)
