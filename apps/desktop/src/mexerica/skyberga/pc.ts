// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isWindows } from '../../lib/platform.ts'

export const pcPanel =
  isWindows ||
  (typeof window !== 'undefined' &&
    'mexericaSkyberga' in window &&
    navigator.userAgent.includes('Linux'))
