export type BrowserProfileKind = 'personal' | 'work' | 'legacy' | 'temporary' | 'bot'
export type ProfileKey = { id: string; kind: BrowserProfileKind }
export type BrowserProfile = ProfileKey & { name: string }
export type BotProfile = BrowserProfile & { partition: string }
export type SitePermission = 'media' | 'geolocation' | 'notifications'
export type ProfileRequest = { team: string; user: string; id?: string } & (
  | { action: 'resolve' | 'list' | 'clear' | 'remove' | 'temporary' | 'legacy' }
  | { action: 'create' | 'rename'; name: string }
  | { action: 'forget'; guest: number; origin: string }
  | { action: 'permit'; guest: number; origin: string; permission: SitePermission | null }
)
export type ProfileResult = {
  profiles: BrowserProfile[]
  current: BrowserProfile
  partition: string
  canClaim: boolean
}
export type BrowserLiveRequest = {
  team: string
  session: string
  id?: number
  /** Reply activity joins the server tool call; a frame or control also requires its turn and tab. */
  operation?: string
  turn?: string
  legacyOnly?: true
  action: 'list' | 'frame' | 'open' | 'pause' | 'resume' | 'stop'
}
export type BrowserLiveTab = {
  id: number
  origin: string
  profile: string
  paused: boolean
  step: string
  dockTab: string
  execution?: BrowserExecution
  dockVisible?: boolean
  previewAllowed?: boolean
  captureRevision?: number
}
export type BrowserExecution = { turn: string; operation: string }
export type BrowserLiveResult = { tabs: BrowserLiveTab[]; frame?: string }
export type BrowserProfilesApi = {
  browserProfile: (request: ProfileRequest) => Promise<ProfileResult>
  browserLive: (request: BrowserLiveRequest) => Promise<BrowserLiveResult>
  onBrowserLiveChanged: (listener: () => void) => () => void
}
