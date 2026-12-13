// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { app } from 'electron'

import { APP_NAME } from './env.ts'

// `main.ts` imports this module first, and it has to stay first. Other modules read
// userData while they load — `local-runtime` builds its Mac screen helper from it — and
// reading it creates the directory, so the path set here is the one they all get. A
// reordered import would quietly hand them Electron's default name instead.
// `app-paths.test.ts` fails if that import moves.
app.setName(APP_NAME)

/** Where this build keeps its data, for the modules that would otherwise read the path. */
export const userDataDir = path.join(app.getPath('appData'), APP_NAME)

app.setPath('userData', userDataDir)

// Only under the e2e harness (scripts/e2e/desktop.ts), which reads this line to find the app's
// profile: anywhere else the path, with the person's user name in it, stays out of the logs.
if (process.env.NUPHOS_E2E === '1') console.log(`[user-data] using ${userDataDir}`)
