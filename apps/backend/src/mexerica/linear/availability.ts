import { config } from '@/config'
import { AppError } from '@/lib/errors'

/** Native Linear (MEP-1325): on by default, `MEXERICA_LINEAR=false` turns it off. */
export const linearEnabled = () => config.mexericaLinear.enabled

export function requireLinear(): void {
  if (!linearEnabled()) {
    throw new AppError(404, 'linear_disabled', 'Linear is not available on this server')
  }
}
