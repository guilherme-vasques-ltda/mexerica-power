import { askUsageData, captureMain, setUsageData, usageDataState } from '../../analytics.ts'

import type { UsageProps } from '../../../shared/mexerica/usage-data.ts'

export const usageDataChannels = {
  'usage-data:state': () => usageDataState(),
  'usage-data:set': (_e: unknown, send: unknown) => setUsageData(send),
  'usage-data:ask': () => askUsageData(),
  'usage-data:capture': (_e: unknown, name: unknown, props?: UsageProps) => {
    if (typeof name === 'string') captureMain(name, props)
  },
}
