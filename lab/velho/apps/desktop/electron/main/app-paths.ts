// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { realpathSync, statSync } from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import './mexerica/packaged-debug-guard.ts'
import { APP_NAME, packagedSmokeHome } from './env.ts'

// `main.ts` imports this module first, and it has to stay first. Other modules read
// userData while they load — `local-runtime` builds its Mac screen helper from it — and
// reading it creates the directory, so the path set here is the one they all get. A
// reordered import would quietly hand them Electron's default name instead.
// `app-paths.test.ts` fails if that import moves.
const smokeHome = packagedSmokeHome()

export const isPackagedSmoke = smokeHome !== undefined

function smokePaths(root: string) {
  if (
    !path.isAbsolute(root) ||
    !path.basename(path.normalize(root)).startsWith('mexerica-smoke-')
  ) {
    throw new Error('Invalid packaged smoke root')
  }

  const canonical = realpathSync(root)

  if (
    !path.basename(canonical).startsWith('mexerica-smoke-') ||
    !statSync(canonical).isDirectory()
  ) {
    throw new Error('Invalid packaged smoke root')
  }

  const paths = {
    home: path.join(canonical, 'home'),
    appData: path.join(canonical, 'app-data'),
    userData: path.join(canonical, 'app-data', APP_NAME),
    sessionData: path.join(canonical, 'session-data'),
  }

  for (const directory of Object.values(paths)) {
    if (path.relative(directory, realpathSync(directory)) || !statSync(directory).isDirectory()) {
      throw new Error('Invalid packaged smoke profile directory')
    }
  }

  return paths
}

function smokeProfile(root: string) {
  try {
    return smokePaths(root)
  } catch (error) {
    // The debug guard lets the smoke switches through for this profile: without it, no app.
    if (app.isPackaged) app.exit(1)
    throw error
  }
}

const isolated = smokeHome === undefined ? null : smokeProfile(smokeHome)

app.setName(APP_NAME)
if (isolated) {
  app.setPath('home', isolated.home)
  app.setPath('appData', isolated.appData)
  app.setPath('sessionData', isolated.sessionData)
}

/** Where this build keeps its data, for the modules that would otherwise read the path. */
export const userDataDir = isolated?.userData ?? path.join(app.getPath('appData'), APP_NAME)

app.setPath('userData', userDataDir)

// Only under the e2e harness (scripts/e2e/desktop.ts), which reads this line to find the app's
// profile: anywhere else the path, with the person's user name in it, stays out of the logs.
if (process.env.NUPHOS_E2E === '1') console.log(`[user-data] using ${userDataDir}`)
if (isolated) console.log('[user-data] smoke isolation active')
