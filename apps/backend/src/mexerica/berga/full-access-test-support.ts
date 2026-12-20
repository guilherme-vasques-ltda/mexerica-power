import { config } from '@/config'

/** Tests only: run `work` with MEXERICA_BERGA_FULL_ACCESS set to `on`, then put it back. */
export async function withBergaFullAccess<T>(on: boolean, work: () => T | Promise<T>): Promise<T> {
  const previous = config.mexericaBergaFullAccess

  Object.assign(config, { mexericaBergaFullAccess: on })
  try {
    return await work()
  } finally {
    Object.assign(config, { mexericaBergaFullAccess: previous })
  }
}
