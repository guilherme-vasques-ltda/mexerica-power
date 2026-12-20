import { optional } from './env'

/** Native Linear (MEP-1325): on unless `MEXERICA_LINEAR` is 0, false, no or off. Read each time. */
export function mexericaLinearConfig() {
  return {
    get enabled() {
      return !/^(?:0|false|no|off)$/iu.test(optional('MEXERICA_LINEAR') ?? '')
    },
  }
}
