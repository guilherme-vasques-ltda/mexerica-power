/**
 * Is there a computer behind this interface? The Desktop has one; the page in a browser does not.
 * Work on a connected computer or a cloud machine goes through the server and is not asked here.
 */
export const hasComputer = (): boolean =>
  (globalThis as { mexericaNoComputer?: boolean }).mexericaNoComputer !== true

/** Pages and Settings sections that act on this computer. */
const NEEDS_COMPUTER = new Set([
  'team.browser',
  'team.deviceApps',
  'team.terminal',
  'device.connectAi',
  'device.localExec',
  'device.deviceApps',
  'device.skyberga',
  'preferences.localSetup',
])

/** Whether a page or section is offered here. Clusters are read with this computer's own client. */
export const offeredHere = (key: string): boolean =>
  hasComputer() || !(NEEDS_COMPUTER.has(key) || key.endsWith('.clusters'))

export const offeredSections = <Section extends { items: { key: string }[] }>(
  sections: Section[],
): Section[] =>
  sections.map((section) => ({
    ...section,
    items: section.items.filter((item) => offeredHere(item.key)),
  }))
