import type { LocalAgentStatus } from '@/lib/agent/devices/local-runtime/protocol'

/** Preserve the account independently of usage, which older computers may omit. */
export function reportedRuntimeUsage(reported?: LocalAgentStatus) {
  return {
    ...(reported?.accountKey && { accountKey: reported.accountKey }),
    ...(reported?.usage !== undefined && {
      usage: reported.usage,
      ...(reported.usageAt && { usageAt: reported.usageAt }),
      ...(reported.usageAccountKey && { usageAccountKey: reported.usageAccountKey }),
    }),
  }
}
