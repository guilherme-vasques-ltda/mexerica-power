// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { WEBHOOK_EVENTS } from '@/lib/webhooks/store'
import { WEBHOOK_SCOPES } from '@/mexerica/webhooks/subscriptions'

export const WEBHOOK_TOOLS = [
  {
    name: 'nuphos_webhooks',
    description:
      "List, create, update, delete, test, rotate secrets, or inspect/retry deliveries for a team's webhooks, " +
      'as Team settings → Webhooks does. Session-scoped webhooks fire for sessions started by nuphos_ask ' +
      'with webhook_id (session.started on first creation, later events also for their non-Bot Tasks); team-scoped webhooks fire for all readable team sessions. ' +
      'Deliveries are signed with HMAC-SHA256 in X-Mexerica-Signature-256 when a webhook encryption key is ' +
      'configured, and the signing secret is returned once on creation or rotation. Team administrators only.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list',
            'create',
            'update',
            'delete',
            'test',
            'rotate_secret',
            'deliveries',
            'retry_delivery',
          ],
        },
        team_id: { type: 'string', description: 'The team. See nuphos_list_teams.' },
        webhook_id: {
          type: 'string',
          description: 'The webhook to inspect, update, rotate, test or delete.',
        },
        delivery_id: {
          type: 'string',
          description: 'Failed delivery id (evt_...) to retry when action is retry_delivery.',
        },
        name: { type: 'string', description: 'Needed to create.' },
        url: {
          type: 'string',
          description: 'An https:// URL on a public address. Needed to create.',
        },
        scope: {
          type: 'string',
          enum: WEBHOOK_SCOPES,
          description: 'session (default) or team for all readable team sessions.',
        },
        events: {
          type: 'array',
          items: { type: 'string', enum: WEBHOOK_EVENTS },
          description: 'The events to send. Needed to create.',
        },
        headers: {
          type: 'array',
          maxItems: 10,
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, value: { type: 'string' } },
            required: ['name'],
          },
          description: 'Sent with every request.',
        },
        enabled: {
          type: 'boolean',
          description:
            'false pauses deliveries. true resumes them and clears why Mexerica switched it off.',
        },
        reauthorize: {
          type: 'boolean',
          description: 'true on update sets the calling admin as the authorizing principal.',
        },
        grace_hours: {
          type: 'number',
          description:
            'Hours (0-168, default 24) to keep the previous secret valid during rotation.',
        },
        limit: {
          type: 'number',
          description: 'Maximum delivery rows to return for deliveries (1-100, default 50).',
        },
      },
      required: ['action', 'team_id'],
    },
  },
] as const
