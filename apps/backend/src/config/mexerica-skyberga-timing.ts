// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { optional } from './env'

export const skybergaTiming =
  optional('NODE_ENV') === 'development' && optional('MEXERICA_SKYBERGA_TIMING') === '1'
