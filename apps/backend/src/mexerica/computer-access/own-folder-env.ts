/** Tells the computer to hold this session's Agent to its own folder (runtime/image/mexerica/own-folder.mjs). */
export const OWN_FOLDER_ENV = 'MEXERICA_OWN_FOLDER'

export const inOwnFolder = (env: Record<string, string> | undefined): boolean =>
  env?.[OWN_FOLDER_ENV] === '1'
