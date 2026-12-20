import { ipcRenderer } from 'electron'

import type { WebhookInput, WebhookRotateSecretOptions } from '../../src/types/webhooks'

export const webhooksApi = {
  atlasListWebhooks: (teamId: string) => ipcRenderer.invoke('atlas:listWebhooks', teamId),
  atlasCreateWebhook: (teamId: string, input: WebhookInput) =>
    ipcRenderer.invoke('atlas:createWebhook', teamId, input),
  atlasUpdateWebhook: (teamId: string, webhookId: string, input: Partial<WebhookInput>) =>
    ipcRenderer.invoke('atlas:updateWebhook', teamId, webhookId, input),
  atlasRotateWebhookSecret: (
    teamId: string,
    webhookId: string,
    options?: WebhookRotateSecretOptions,
  ) => ipcRenderer.invoke('atlas:rotateWebhookSecret', teamId, webhookId, options),
  atlasListWebhookDeliveries: (teamId: string, webhookId: string, limit?: number) =>
    ipcRenderer.invoke('atlas:listWebhookDeliveries', teamId, webhookId, limit),
  atlasRetryWebhookDelivery: (teamId: string, webhookId: string, deliveryId: string) =>
    ipcRenderer.invoke('atlas:retryWebhookDelivery', teamId, webhookId, deliveryId),
  atlasDeleteWebhook: (teamId: string, webhookId: string) =>
    ipcRenderer.invoke('atlas:deleteWebhook', teamId, webhookId),
  atlasTestWebhook: (teamId: string, webhookId: string) =>
    ipcRenderer.invoke('atlas:testWebhook', teamId, webhookId),
}
