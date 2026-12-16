import { call } from './client'

import type {
  WebhookDeliverySummary,
  WebhookInput,
  WebhookListing,
  WebhookMutationResult,
  WebhookRotateSecretOptions,
  WebhookTestResult,
} from '../../src/types/webhooks'

function path(teamId: string, webhookId?: string): string {
  const base = `/teams/${encodeURIComponent(teamId)}/webhooks`

  return webhookId ? `${base}/${encodeURIComponent(webhookId)}` : base
}

export function listWebhooks(teamId: string): Promise<WebhookListing> {
  return call<WebhookListing>('GET', path(teamId))
}

export function createWebhook(teamId: string, input: WebhookInput): Promise<WebhookMutationResult> {
  return call<WebhookMutationResult>('POST', path(teamId), input, { retry: false })
}

export function updateWebhook(
  teamId: string,
  webhookId: string,
  input: Partial<WebhookInput>,
): Promise<WebhookMutationResult> {
  return call<WebhookMutationResult>('PATCH', path(teamId, webhookId), input, { retry: false })
}

export function rotateWebhookSecret(
  teamId: string,
  webhookId: string,
  options?: WebhookRotateSecretOptions,
): Promise<WebhookMutationResult> {
  return call<WebhookMutationResult>(
    'POST',
    `${path(teamId, webhookId)}/rotate-secret`,
    options ?? {},
    {
      retry: false,
    },
  )
}

export async function listWebhookDeliveries(
  teamId: string,
  webhookId: string,
  limit?: number,
): Promise<WebhookDeliverySummary[]> {
  const suffix = limit === undefined ? '' : `?limit=${encodeURIComponent(String(limit))}`
  const res = await call<{ deliveries: WebhookDeliverySummary[] }>(
    'GET',
    `${path(teamId, webhookId)}/deliveries${suffix}`,
  )

  return res.deliveries
}

export async function retryWebhookDelivery(
  teamId: string,
  webhookId: string,
  deliveryId: string,
): Promise<WebhookDeliverySummary> {
  const res = await call<{ delivery: WebhookDeliverySummary }>(
    'POST',
    `${path(teamId, webhookId)}/deliveries/${encodeURIComponent(deliveryId)}/retry`,
    undefined,
    { retry: false },
  )

  return res.delivery
}

export async function deleteWebhook(teamId: string, webhookId: string): Promise<void> {
  await call('DELETE', path(teamId, webhookId), undefined, { retry: false })
}

export function testWebhook(teamId: string, webhookId: string): Promise<WebhookTestResult> {
  return call<WebhookTestResult>('POST', `${path(teamId, webhookId)}/test`, undefined, {
    retry: false,
  })
}
