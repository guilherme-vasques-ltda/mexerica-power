// The installed app reads no development variable. `env.ts` imports this first, so they are gone
// before any module decides how to run.
const DEVELOPMENT_ENV = /^(?:VITE_DEV_SERVER_URL$|ATLAS_DEV_|NUPHOS_E2E_)/iu

export function dropDevelopmentEnv({
  env,
  versions,
  defaultApp,
}: {
  env: NodeJS.ProcessEnv
  versions: { electron?: string }
  /** Set by Electron only when the app is run by the development executable. */
  defaultApp?: boolean
}): void {
  if (!versions.electron || defaultApp) return
  for (const name of Object.keys(env)) {
    if (DEVELOPMENT_ENV.test(name)) Reflect.deleteProperty(env, name)
  }
}

dropDevelopmentEnv(process)
