import type { WebhookInput, WebhookRotateSecretOptions } from '../types/webhooks'

export const webhooksApi = {
  atlasListWebhooks: (teamId: string) => window.api.atlasListWebhooks(teamId),
  atlasCreateWebhook: (teamId: string, input: WebhookInput) =>
    window.api.atlasCreateWebhook(teamId, input),
  atlasUpdateWebhook: (teamId: string, webhookId: string, input: Partial<WebhookInput>) =>
    window.api.atlasUpdateWebhook(teamId, webhookId, input),
  atlasRotateWebhookSecret: (
    teamId: string,
    webhookId: string,
    options?: WebhookRotateSecretOptions,
  ) => window.api.atlasRotateWebhookSecret(teamId, webhookId, options),
  atlasListWebhookDeliveries: (teamId: string, webhookId: string, limit?: number) =>
    window.api.atlasListWebhookDeliveries(teamId, webhookId, limit),
  atlasRetryWebhookDelivery: (teamId: string, webhookId: string, deliveryId: string) =>
    window.api.atlasRetryWebhookDelivery(teamId, webhookId, deliveryId),
  atlasDeleteWebhook: (teamId: string, webhookId: string) =>
    window.api.atlasDeleteWebhook(teamId, webhookId),
  atlasTestWebhook: (teamId: string, webhookId: string) =>
    window.api.atlasTestWebhook(teamId, webhookId),
}
