// Image creation with the server's own stores, keys, files and network.
import { config } from '@/config'
import { decryptLinearSecret, encryptLinearSecret } from '@/lib/byos/secrets'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { ownedBot } from '@/mexerica/bot-storage/access'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { publicUrl } from '@/mexerica/bot-storage/ticket'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { endAccountImages } from './bot-gone'
import { botImageFiles } from './files'
import { imageToolModuleWith } from './module'
import { falToolModuleWith } from './relay-module'
import { mongoFalRelayStore } from './relay-store'
import { falFetch } from './net'
import { pursueImage, sweepImages } from './pursue'
import {
  mongoImageChoiceStore,
  mongoImageKeyStore,
  mongoImageOrderStore,
  mongoImageUsageStore,
} from './store'

import type { FalRelayRouteDeps } from './relay-routes'
import type { ImageRouteDeps } from './routes'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const ROUND_EVERY_MS = 1500
/** About three minutes; an order that takes longer is the sweep's. */
const ROUNDS = 120
const SWEEP_EVERY_MS = 20_000

/** The image is kept in the Bot's files, so without them nothing is offered. */
const settings = () => ({
  ...config.mexericaImages,
  enabled: config.mexericaImages.enabled && config.mexericaBotStorage.enabled,
})

const liveDeps = () => ({
  settings,
  owned: async (bot: { teamId: string; sessionId: string; userId: string }) =>
    (await botOfConversation(bot.sessionId, bot.teamId))?.userId === bot.userId &&
    (await getTeamMembership(bot.userId, bot.teamId)) !== null,
  choices: mongoImageChoiceStore(),
  keys: mongoImageKeyStore(),
  deletionPending: accountDeletionRequested,
  sealer: { seal: encryptLinearSecret, open: decryptLinearSecret },
  orders: mongoImageOrderStore(),
  usage: mongoImageUsageStore(),
  files: botImageFiles(),
  http: falFetch,
  log: (event: string, fields: Record<string, string | number>) => logEvent('info', event, fields),
  now: () => new Date(),
})

async function follow(orderId: string) {
  const deps = liveDeps()

  for (let round = 0; round < ROUNDS; round++) {
    await new Promise((resolve) => setTimeout(resolve, ROUND_EVERY_MS))
    if (await pursueImage(deps, orderId)) return
  }
}

export const imageRouteDeps = (): ImageRouteDeps => ({
  ...liveDeps(),
  ownedBot,
  removeAll: (userId) => endAccountImages(userId),
  // The sweep takes over whatever this leaves.
  follow: (orderId) => void follow(orderId).catch(() => undefined),
})

export const imageToolModule = (ctx: PreviewToolContext): Promise<PreviewToolModule> =>
  imageToolModuleWith(ctx, {
    ...liveDeps(),
    bot: botOfConversation,
    publish: publishPreviewFrame,
  })

/** Letting a Bot ask for an image never lets it send requests of its own: that is another list. */
export const falRelayDeps = (): FalRelayRouteDeps => ({
  ...liveDeps(),
  choices: mongoImageChoiceStore(undefined, 'relayBots'),
  relay: mongoFalRelayStore(),
  requestsPerDay: () => config.mexericaFalRequestsPerDay,
  bot: botOfConversation,
})

export const falToolModule = (ctx: PreviewToolContext): Promise<PreviewToolModule> =>
  falToolModuleWith(ctx, {
    ...falRelayDeps(),
    publish: publishPreviewFrame,
    queueUrl: () => publicUrl('/mexerica-fal/queue'),
  })

/** Finishes what a stopped server left, on every server; each order is taken by one at a time. */
export function startImageSweep(): () => void {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void sweepImages(liveDeps())
      .catch(() => logEvent('warn', 'mexerica.images.sweep_failed', {}))
      .finally(() => {
        running = false
      })
  }, SWEEP_EVERY_MS)

  timer.unref()

  return () => clearInterval(timer)
}
