import { bool } from './env'

/** Plugin platform catalog (MEP-1586): off unless `MEXERICA_PLUGIN_PLATFORM` is true. Read each time. */
export function mexericaPluginPlatformConfig() {
  return {
    get enabled() {
      return bool('MEXERICA_PLUGIN_PLATFORM', false)
    },
  }
}
