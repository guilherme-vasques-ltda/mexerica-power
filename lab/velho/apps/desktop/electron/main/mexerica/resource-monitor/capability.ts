export function monitorCapability(value: unknown) {
  return (
    value !== null &&
    typeof value === 'object' &&
    'botResourceMonitor' in value &&
    value.botResourceMonitor === 1
  )
}
