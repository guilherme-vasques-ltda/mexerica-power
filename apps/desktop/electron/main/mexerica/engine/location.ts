import path from 'node:path'

import { enginePackage, engineProvider } from './inventory.ts'

/** A packaged engine never follows a development or local-runtime override. */
export function engineDirectory(
  app: { isPackaged: boolean; getAppPath: () => string },
  resources: string,
  development: boolean,
  target = `${process.platform}-${process.arch}`,
) {
  if (app.isPackaged)
    return enginePackage.packaged.some((item) => item === target)
      ? path.join(resources, engineProvider)
      : undefined

  if (development) return path.join(app.getAppPath(), 'node_modules', '.cache', engineProvider)
}
