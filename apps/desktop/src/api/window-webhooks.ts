import type {
  WebhookInput,
  WebhookListing,
  WebhookMutationResult,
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
  atlasRotateWebhookSecret(teamId: string, webhookId: string): Promise<WebhookMutationResult>
  atlasDeleteWebhook(teamId: string, webhookId: string): Promise<void>
  atlasTestWebhook(teamId: string, webhookId: string): Promise<WebhookTestResult>
}
