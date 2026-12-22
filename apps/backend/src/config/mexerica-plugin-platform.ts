import { bool } from './env'

/**
 * Plugin platform (MEP-1586), read each time. `enabled`, off by default, turns on the plugin tools,
 * jobs and the restrictive overlay on older plugins; `catalog`, on by default, only shows the
 * read-only catalog.
 */
export function mexericaPluginPlatformConfig() {
  return {
    get enabled() {
      return bool('MEXERICA_PLUGIN_PLATFORM', false)
    },
    get catalog() {
      return bool('MEXERICA_PLUGIN_CATALOG', true) || bool('MEXERICA_PLUGIN_PLATFORM', false)
    },
  }
}
