import { AsyncLocalStorage } from 'node:async_hooks'

const bridgeRequest = new AsyncLocalStorage<true>()

export function withoutBridgeTelemetry<T>(run: () => T): T {
  return bridgeRequest.run(true, run)
}

export function isBridgeRequest(): boolean {
  return bridgeRequest.getStore() === true
}
