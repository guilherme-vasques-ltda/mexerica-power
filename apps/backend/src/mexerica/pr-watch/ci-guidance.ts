const PROVIDERS = [
  {
    pattern: /\bboat\b/i,
    label: 'Boat',
    memory: 'Boat adds "Out of memory on Boat" to the job when it runs out of memory',
  },
  {
    pattern: /\binstabox\b/i,
    label: 'InstaBox',
    memory:
      'on InstaBox, oomKilled means it ran out of memory (exit code 137 alone may be another kill)',
  },
  {
    pattern: /\bnomac\b/i,
    label: 'NoMac',
    memory: 'on NoMac, exit code 137 may mean it ran out of memory',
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
    'Use the GitHub skill: `gh run view --log-failed` for the log; `gh run rerun --failed` re-runs only the failed jobs when your GitHub access allows it, otherwise tell the person which job to re-run.',
    `Out of memory: ${found.map((provider) => provider.memory).join('; ')}; if so, re-run once, then suggest a larger runner.`,
  ].join(' ')
}
