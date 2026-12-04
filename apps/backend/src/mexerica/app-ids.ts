// The store ids of the Mexerica phone apps. Push registration still accepts the
// ids the apps carried before the rename, so an installed build keeps working
// against this server and a newer build against an older server.

export const IOS_BUNDLE_ID = 'computer.mexerica.appios'
export const ANDROID_APPLICATION_ID = 'computer.mexerica.android'
export const LEGACY_ANDROID_APPLICATION_ID = 'ai.nuphos.android'
export const ANDROID_APPLICATION_IDS = [
  ANDROID_APPLICATION_ID,
  LEGACY_ANDROID_APPLICATION_ID,
] as const
