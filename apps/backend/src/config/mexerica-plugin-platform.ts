import { bool } from './env'

/**
 * Plugin platform (MEP-1586), off by default and read each time. `enabled` turns on the plugin tools,
 * jobs and the restrictive overlay on older plugins; `catalog` only shows the read-only catalog.
 */
export function mexericaPluginPlatformConfig() {
  return {
    get enabled() {
      return bool('MEXERICA_PLUGIN_PLATFORM', false)
    },
    get catalog() {
      return bool('MEXERICA_PLUGIN_CATALOG', false) || bool('MEXERICA_PLUGIN_PLATFORM', false)
    },
  }
}
