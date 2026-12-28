import type { impersonateSa } from './gcp'

export function clientOptionsFor(impersonated: Awaited<ReturnType<typeof impersonateSa>>) {
  return { authClient: impersonated as never }
}
