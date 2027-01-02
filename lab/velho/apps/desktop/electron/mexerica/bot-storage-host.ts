// The bot's files kept on this computer (bot-storage-device.ts), wired into a host's tunnel: the
// headless host `agent` runs on a server without the Desktop serves them as the Desktop does (MEP-427).
import { BotStorageDeviceStream, botStorageRoot, withBotStorage } from './bot-storage-device.ts'

import type { LocalRuntimeTunnelStatus } from '../main/local-runtime/tunnel-protocol.ts'

/** The status announcing the storage stream, and the stream itself, kept under one root. */
export function botStorageHost(status: () => LocalRuntimeTunnelStatus, root = botStorageRoot()) {
  return {
    status: withBotStorage(status),
    connectStorage: () => new BotStorageDeviceStream(root),
  }
}
