import * as atlas from '../atlas'

import type { WebhookInput, WebhookRotateSecretOptions } from '../../src/types/webhooks'

export const webhooksChannels = {
  'atlas:listWebhooks': (_e: unknown, teamId: string) => atlas.listWebhooks(teamId),
  'atlas:createWebhook': (_e: unknown, teamId: string, input: WebhookInput) =>
    atlas.createWebhook(teamId, input),
  'atlas:updateWebhook': (
    _e: unknown,
    teamId: string,
    webhookId: string,
    input: Partial<WebhookInput>,
  ) => atlas.updateWebhook(teamId, webhookId, input),
  'atlas:rotateWebhookSecret': (
    _e: unknown,
    teamId: string,
    webhookId: string,
    options?: WebhookRotateSecretOptions,
  ) => atlas.rotateWebhookSecret(teamId, webhookId, options),
  'atlas:listWebhookDeliveries': (_e: unknown, teamId: string, webhookId: string, limit?: number) =>
    atlas.listWebhookDeliveries(teamId, webhookId, limit),
  'atlas:retryWebhookDelivery': (
    _e: unknown,
    teamId: string,
    webhookId: string,
    deliveryId: string,
  ) => atlas.retryWebhookDelivery(teamId, webhookId, deliveryId),
  'atlas:deleteWebhook': (_e: unknown, teamId: string, webhookId: string) =>
    atlas.deleteWebhook(teamId, webhookId),
  'atlas:testWebhook': (_e: unknown, teamId: string, webhookId: string) =>
    atlas.testWebhook(teamId, webhookId),
}
