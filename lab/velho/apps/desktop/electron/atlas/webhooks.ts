import { call } from './client'

import type {
  WebhookInput,
  WebhookListing,
  WebhookMutationResult,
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
): Promise<WebhookMutationResult> {
  return call<WebhookMutationResult>(
    'POST',
    `${path(teamId, webhookId)}/rotate-secret`,
    {},
    { retry: false },
  )
}

export async function deleteWebhook(teamId: string, webhookId: string): Promise<void> {
  await call('DELETE', path(teamId, webhookId), undefined, { retry: false })
}

export function testWebhook(teamId: string, webhookId: string): Promise<WebhookTestResult> {
  return call<WebhookTestResult>('POST', `${path(teamId, webhookId)}/test`, undefined, {
    retry: false,
  })
}
