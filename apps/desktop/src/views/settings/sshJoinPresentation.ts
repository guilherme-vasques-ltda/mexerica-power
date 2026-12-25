// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { SshJoinProblem } from '../../api/device-types.ts'

/** Why connecting over SSH stopped, and what the user can do instead. */
export function sshJoinNotice(problem: SshJoinProblem | 'timeout', host: string) {
  switch (problem) {
    case 'no-ssh':
      return {
        title: t('SSH is not available on this computer'),
        description: t('Install OpenSSH, or run the command on the machine yourself.'),
      }
    case 'host-key':
      return {
        title: t('{host} is not a trusted host yet', { host }),
        description: t(
          'Run ssh {host} once in a terminal to accept its key, or run the command on the machine yourself.',
          { host },
        ),
      }
    case 'auth':
      return {
        title: t('Could not sign in to {host}', { host }),
        description: t(
          'Desktop signs in only with your SSH keys and ssh-agent, never a password. Add a key, or run the command on the machine yourself.',
        ),
      }
    case 'unreachable':
      return {
        title: t('Could not reach {host}', { host }),
        description: t(
          'Check the host and your network, or run the command on the machine yourself.',
        ),
      }
    case 'timeout':
      return {
        title: t('{host} has not come online yet', { host }),
        description: t('Mexerica was started there. Its log is {logFile} on that machine.', {
          logFile: '~/.mexerica-agent.log',
        }),
      }
    case 'blocked':
      return {
        title: t('{host} is blocked from reaching Mexerica', { host }),
        description: t(
          'Mexerica refused the address of that machine (error 403), which happens with some cloud providers. Connect a machine from another provider, or contact support.',
        ),
      }
    case 'failed':
      return {
        title: t('Setup failed on {host}', { host }),
        description: t('See the output, or run the command on the machine yourself.'),
      }
  }
}
