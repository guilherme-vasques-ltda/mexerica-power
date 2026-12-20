import { config } from '@/config'

export const resourceMonitorCapabilities = () =>
  config.mexericaBotResourceMonitor ? { botResourceMonitor: 1 as const } : {}
