import type {
  WebhookDeliverySummary,
  WebhookInput,
  WebhookListing,
  WebhookMutationResult,
  WebhookRotateSecretOptions,
  WebhookTestResult,
} from '../types/webhooks'

export type WindowWebhooksApi = {
  atlasListWebhooks(teamId: string): Promise<WebhookListing>
  atlasCreateWebhook(teamId: string, input: WebhookInput): Promise<WebhookMutationResult>
  atlasUpdateWebhook(
    teamId: string,
    webhookId: string,
    input: Partial<WebhookInput>,
  ): Promise<WebhookMutationResult>
  atlasRotateWebhookSecret(
    teamId: string,
    webhookId: string,
    options?: WebhookRotateSecretOptions,
  ): Promise<WebhookMutationResult>
  atlasListWebhookDeliveries(
    teamId: string,
    webhookId: string,
    limit?: number,
  ): Promise<WebhookDeliverySummary[]>
  atlasRetryWebhookDelivery(
    teamId: string,
    webhookId: string,
    deliveryId: string,
  ): Promise<WebhookDeliverySummary>
  atlasDeleteWebhook(teamId: string, webhookId: string): Promise<void>
  atlasTestWebhook(teamId: string, webhookId: string): Promise<WebhookTestResult>
}
