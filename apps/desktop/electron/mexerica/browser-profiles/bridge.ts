import type {
  BrowserProfile,
  BrowserLiveRequest,
  BrowserLiveResult,
} from '../../../shared/mexerica/browser-profiles.ts'
import type { Session, WebContents } from 'electron'

export const downloads = new WeakMap<WebContents, () => boolean>()
export const profileSessions = new WeakSet<Session>()
export type AgentSession = {
  browser: Session
  profile: BrowserProfile
  active: () => boolean
  clicks?: ReturnType<import('./catalog.ts').Catalog['clicks']>
  grant?: ReturnType<typeof import('./access.ts').botGrant>
}
type Binding = {
  agent: (
    host: WebContents,
    team: string,
    conversation: string,
    bot?: string,
  ) => Promise<AgentSession>
  approve: (
    host: WebContents,
    profile: string,
    origin: string,
    description: string,
  ) => Promise<boolean>
}
let binding: Binding | undefined

export function bindProfiles(value: Binding) {
  binding = value
}
export function agentProfile(host: WebContents, team: string, conversation: string, bot?: string) {
  if (!binding) throw new Error('Browser profiles are not available.')

  return binding.agent(host, team, conversation, bot)
}
export function confirmAction(
  host: WebContents,
  profile: string,
  origin: string,
  description: string,
) {
  return binding?.approve(host, profile, origin, description) ?? Promise.resolve(false)
}
type LiveHandler = (host: WebContents, request: BrowserLiveRequest) => Promise<BrowserLiveResult>
let handler: LiveHandler | undefined

export function setLiveHandler(run: LiveHandler) {
  handler = run
}
export function liveRequest(host: WebContents, request: BrowserLiveRequest) {
  if (!handler) throw new Error('Browser unavailable')

  return handler(host, request)
}
