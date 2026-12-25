// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import type { Accounts } from './accounts'

export const field = (params: unknown, name: string) =>
  params && typeof params === 'object' ? (params as Record<string, unknown>)[name] : undefined

/** The methods both bridges answer the same way, straight from the accounts. */
export function accountHandlers(accounts: Accounts) {
  return {
    'account.start': (p: unknown) => accounts.start(field(p, 'account'), field(p, 'generation')),
    'account.pairingCode': (p: unknown) =>
      accounts.pairingCode(field(p, 'account'), field(p, 'phone'), field(p, 'generation')),
    'account.stop': (p: unknown) => accounts.stop(field(p, 'account'), field(p, 'generation')),
    'account.media': (p: unknown) =>
      accounts.media(
        field(p, 'account'),
        field(p, 'generation'),
        field(p, 'types'),
        field(p, 'rev'),
      ),
    'media.put': (p: unknown) => accounts.sendMedia(p),
    'media.drop': (p: unknown) => accounts.dropMedia(p),
    stats: () => ({
      rss: process.memoryUsage().rss,
      heapUsed: process.memoryUsage().heapUsed,
      accounts: accounts.list(),
    }),
  }
}
