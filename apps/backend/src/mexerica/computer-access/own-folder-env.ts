/** Whose folder this session's Agent is held to on the computer (runtime/image/mexerica/own-folder.mjs). */
export const OWN_FOLDER_ENV = 'MEXERICA_OWN_FOLDER'

export const inOwnFolder = (env: Record<string, string> | undefined): boolean =>
  Boolean(env?.[OWN_FOLDER_ENV])
