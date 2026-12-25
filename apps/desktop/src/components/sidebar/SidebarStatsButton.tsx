// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type SidebarStatsButtonProps = {
  teamId: string
  active: string
  agentSessionId: string | null
  onSelect: (key: string) => void
  /** Drawn in the icon rail: as large as its other buttons, named beside it. */
  rail?: boolean
}
