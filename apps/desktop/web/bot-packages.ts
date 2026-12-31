// The Agent packages carry every file they install: they load when a screen asks for them.
type Channels =
  typeof import('../electron/mexerica/bot-packages/channels.ts').botPackageChannels

const lazy =
  <Name extends keyof Channels>(name: Name) =>
  async (...args: unknown[]) => {
    const { botPackageChannels } = await import('../electron/mexerica/bot-packages/channels.ts')

    return (botPackageChannels[name] as (...a: unknown[]) => unknown)(...args)
  }

export const botPackageChannels = {
  'mexerica:botPackages': lazy('mexerica:botPackages'),
  'mexerica:botPackagesRequest': lazy('mexerica:botPackagesRequest'),
  'mexerica:botPackageUpdate': lazy('mexerica:botPackageUpdate'),
  'mexerica:botPackageSave': lazy('mexerica:botPackageSave'),
}
