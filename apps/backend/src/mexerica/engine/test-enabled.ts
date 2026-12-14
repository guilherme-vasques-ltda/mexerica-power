import { afterEach, beforeEach } from 'bun:test'

import { config } from '@/config'

export function useEnabledEngine() {
  const previous = config.mexericaEngineEnabled

  beforeEach(() => {
    config.mexericaEngineEnabled = true
  })
  afterEach(() => {
    config.mexericaEngineEnabled = previous
  })
}
