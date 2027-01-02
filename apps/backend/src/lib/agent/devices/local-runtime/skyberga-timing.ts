// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { skybergaTiming } from '@/config/mexerica-skyberga-timing'

export function instanceTiming(method: unknown, op: unknown) {
  if (!skybergaTiming || method !== 'skyberga' || (op !== 'steps' && op !== 'steps-wait')) return
  const began = performance.now()
  let sent: number | undefined
  let received: number | undefined
  return {
    sent() {
      sent = performance.now()
    },
    received() {
      received ??= performance.now()
    },
    done() {
      const end = performance.now()
      const result = [
        ['wall', end - began],
        ['tunnel_open', (sent ?? end) - began],
        ...(sent === undefined ? [] : [['request_to_reply_or_end', (received ?? end) - sent]]),
        ...(received === undefined ? [] : [['decode', end - received]]),
      ].map(([name, ms]) => ({
        name: `server.${op}.${name}`,
        count: 1,
        ms: Math.round(Number(ms) * 1000) / 1000,
      }))
      console.info('[skyberga-step-timing]', JSON.stringify(result))
    },
  }
}
