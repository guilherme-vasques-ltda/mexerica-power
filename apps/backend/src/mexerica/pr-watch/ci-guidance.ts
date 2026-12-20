const PROVIDERS = [
  {
    pattern: /boat/i,
    label: 'Boat',
    memory: 'Boat adds "Out of memory on Boat" to the job when it runs out of memory',
  },
  {
    pattern: /instabox/i,
    label: 'InstaBox',
    memory: 'on InstaBox, exit code 137 or oomKilled means it ran out of memory',
  },
  {
    pattern: /nomac/i,
    label: 'NoMac',
    memory: 'on NoMac, a killed or silent job usually means it ran out of memory',
  },
]

const FAILED_LIST = /failed \((.*)\)/

/** Extra lines for the wake notice when a failed check names a Boat, InstaBox or NoMac runner. */
export function ciGuidance(summary: string): string {
  const failed = FAILED_LIST.exec(summary)?.[1] ?? ''
  const found = PROVIDERS.filter((provider) => provider.pattern.test(failed))

  if (!found.length) return ''

  return [
    `Failing checks run on ${found.map((provider) => provider.label).join(', ')}.`,
    'Use the GitHub skill: `gh run view --log-failed` for the log, `gh run rerun --failed` to re-run only the failed jobs.',
    `Out of memory: ${found.map((provider) => provider.memory).join('; ')}; if so, re-run once, then ask for a larger runner.`,
  ].join(' ')
}
