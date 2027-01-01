// pi-acp puts the provider's id before each model's name. For a connection made with a key that id is
// one Mexerica made up (pi-connections.mjs), and the name already ends with the connection's own.
const ANCHOR = 'name: `${provider}/${name}`,'

/** The source of pi-acp that names those models alone. A line that moved stops the build. */
export function namePiKeyModels(source) {
  if (source.split(ANCHOR).length !== 2) throw new Error('pi-acp: the name of a model moved')

  return source.replace(
    ANCHOR,
    () => 'name: provider.startsWith("key-") ? name : `${provider}/${name}`,',
  )
}
