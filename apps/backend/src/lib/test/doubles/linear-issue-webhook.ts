import { mock } from 'bun:test'

import * as actual from '@/lib/agent/linear-issue-webhook'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/linear-issue-webhook', actual)

await mock.module('@/lib/agent/linear-issue-webhook', () => double)

export const useLinearIssueWebhook = makeInstaller<typeof actual>(
  '@/lib/agent/linear-issue-webhook',
)
