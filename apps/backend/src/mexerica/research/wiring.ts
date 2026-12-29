// Research with the server's own stores, keys and network.
import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { ownedBot } from '@/mexerica/bot-storage/access'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { meterWebSearch } from '@/mexerica/metering/sources'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'
import { safeWebFetch } from '@/mexerica/websearch/policy'

import { correctionDocumentChecks } from './correction'
import { correctionAvailable } from './correction-document'
import { correctionStore } from './correction-store'
import { researchToolModuleWith } from './module'
import { recentPages } from './page-reading'
import {
  eraseAccountResearch,
  mongoResearchChoiceStore,
  mongoResearchKeyStore,
  mongoResearchUsageStore,
} from './store'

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

const pages = recentPages()

const moduleDeps = (): ResearchModuleDeps => ({
  settings: () => config.mexericaResearch,
  bot: botOfConversation,
  choices: mongoResearchChoiceStore(),
  keys: mongoResearchKeyStore(),
  deletionPending: accountDeletionRequested,
  sealer,
  usage: mongoResearchUsageStore(),
  pages,
  http,
  policy: () => ({
    blockedDomains: config.mexericaWebsearch.blockedDomains,
    allowedDomains: config.mexericaWebsearch.allowedDomains,
  }),
  meter: meterWebSearch,
  now: () => new Date(),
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
})

export function researchToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  return researchToolModuleWith(ctx, moduleDeps())
}
