export const PAUSED_CONNECTOR_PROVIDERS = ['supabase', 'vercel'] as const

export const mexericaConnectorAvailability = { supabaseAndVercel: false }

export function isMexericaConnectorAvailable(provider: string): boolean {
  return (
    mexericaConnectorAvailability.supabaseAndVercel ||
    !PAUSED_CONNECTOR_PROVIDERS.some((paused) => paused === provider)
  )
}
