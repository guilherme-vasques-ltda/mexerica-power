// Research with the server's own stores, keys and network.
import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity/teams'
import { getConversationBySessionId } from '@/lib/agent/db'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { ownedBot } from '@/mexerica/bot-storage/access'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { holdsGoogle } from '@/mexerica/chrome-extension/web-lock'
import { meterWebSearch } from '@/mexerica/metering/sources'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'
import { safeWebFetch } from '@/mexerica/websearch/policy'

import { correctionDocumentChecks } from './correction'
import { correctionAvailable } from './correction-document'
import { correctionStore } from './correction-store'
import { researchToolModuleWith } from './module'
import { recentPages } from './page-reading'
import { mongoManagedSources } from './sources/store'
import {
  eraseAccountResearch,
  mongoResearchChoiceStore,
  mongoResearchKeyStore,
  mongoResearchUsageStore,
} from './store'

import type { ManagedSourceDeps } from './sources/refresh'
import type { ResearchModuleDeps } from './module'
import type { ResearchRouteDeps } from './routes'
import type { ResearchHttp } from './run'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

/** The request carries the person's key, so it goes to the service's own host and nowhere else. */
const http: ResearchHttp = ({ url, ...init }) =>
  safeWebFetch(url, {
    ...init,
    timeoutMs: config.mexericaWebsearch.timeoutMs,
    maxResponseBytes: config.mexericaWebsearch.maxResponseBytes,
    maxRedirects: 0,
    policy: { blockedDomains: [], allowedDomains: [] },
    overflowBehavior: 'abort',
  })

const sealer = { seal: encryptLinearSecret, open: decryptLinearSecret }

const policy = () => ({
  blockedDomains: config.mexericaWebsearch.blockedDomains,
  allowedDomains: config.mexericaWebsearch.allowedDomains,
})

const sources: ManagedSourceDeps = {
  store: mongoManagedSources,
  now: () => new Date(),
  policy,
  authorize: async ({ teamId, botId, userId }) =>
    config.mexericaResearch.enabled &&
    !!(await getTeamMembership(userId, teamId)) &&
    !(await getConversationBySessionId(botId))?.archivedAt &&
    (await botOfConversation(botId, teamId))?.userId === userId &&
    !(await accountDeletionRequested(userId)),
  fetch: (url) =>
    safeWebFetch(url, {
      timeoutMs: config.mexericaWebsearch.timeoutMs,
      maxResponseBytes: config.mexericaWebsearch.maxResponseBytes,
      maxRedirects: 0,
      policy: policy(),
      enforceAllowlist: true,
      overflowBehavior: 'abort',
    }),
}

const pages = recentPages()

const moduleDeps = (): ResearchModuleDeps => ({
  settings: () => config.mexericaResearch,
  bot: botOfConversation,
  choices: mongoResearchChoiceStore(),
  keys: mongoResearchKeyStore(),
  deletionPending: accountDeletionRequested,
  holdsGoogle,
  sealer,
  usage: mongoResearchUsageStore(),
  pages,
  http,
  policy,
  meter: meterWebSearch,
  now: () => new Date(),
  sources,
})

/** Shared by workflows that use the person's pinned research service. */
export const researchRunDeps = moduleDeps

export const researchRouteDeps = (): ResearchRouteDeps => ({
  settings: () => config.mexericaResearch,
  choices: mongoResearchChoiceStore(),
  keys: mongoResearchKeyStore(),
  sealer,
  http,
  ownedBot,
  deletionPending: accountDeletionRequested,
  removeAll: eraseAccountResearch,
  correction: {
    available: correctionAvailable,
    deps: { research: researchRunDeps(), store: correctionStore(), ...correctionDocumentChecks },
  },
  now: () => new Date(),
  sources,
})

export function researchToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  return researchToolModuleWith(ctx, moduleDeps())
}
