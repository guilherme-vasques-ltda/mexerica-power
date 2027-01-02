// The runtime reports its state in English; the person reads it in the app's language (MEP-983).
// Only the runtime's fixed sentences are translated: a plan step or an agent's own words pass as they are.
import { t } from '../../i18n/index.ts'
import { runtimeStateLabel } from '../../lib/runtimeExecution.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const LABELS: Record<string, () => string> = {
  'Waiting for plan approval': () => t('Waiting for plan approval'),
  'Waiting for access approval': () => t('Waiting for access approval'),
  'Waiting for approval': () => t('Waiting for approval'),
  'Waiting for a tool on your device': () => t('Waiting for a tool on your device'),
  'Waiting for input': () => t('Waiting for input'),
  'Stopping…': () => t('Stopping…'),
  'Reading or updating session settings…': () => t('Reading or updating session settings…'),
  'Loading the session…': () => t('Loading the session…'),
  'Sending your message…': () => t('Sending your message…'),
  'Continuing after a background task…': () => t('Continuing after a background task…'),
  'Automatic continuation paused: output connection lost': () =>
    t('Automatic continuation paused: output connection lost'),
  'Waiting to continue after a background task…': () =>
    t('Waiting to continue after a background task…'),
  'Finishing the request…': () => t('Finishing the request…'),
  'Starting…': () => t('Starting…'),
  'Finalizing the interrupted request…': () => t('Finalizing the interrupted request…'),
  'Preparing the session…': () => t('Preparing the session…'),
  'Running tools…': () => t('Running tools…'),
  'Retrying the model request…': () => t('Retrying the model request…'),
  'Responding…': () => t('Responding…'),
  'Thinking…': () => t('Thinking…'),
  'Working…': () => t('Working…'),
  'Waiting for the runtime to finish the request…': () =>
    t('Waiting for the runtime to finish the request…'),
  'Request failed': () => t('Request failed'),
  Stopped: () => t('Stopped'),
  'Stopped at the output limit': () => t('Stopped at the output limit'),
  'Stopped at the turn limit': () => t('Stopped at the turn limit'),
  'The agent declined the request': () => t('The Bot declined the request'),
  'Session interrupted': () => t('Session interrupted'),
  'Runtime state is unknown': () => t('Runtime state is unknown'),
  'Background tools are still running': () => t('Background tools are still running'),
  'Ready to start': () => t('Ready to start'),
  Ready: () => t('Ready'),
  'Connection lost — runtime status unavailable': () =>
    t('Connection lost — runtime status unavailable'),
  'Runtime status unavailable — runtime update required': () =>
    t('Runtime status unavailable — runtime update required'),
}

export function runtimeLabelText(label: string): string {
  return Object.hasOwn(LABELS, label) ? LABELS[label]() : label
}

/** \`runtimeStateLabel\` in the person's language. */
export function shownRuntimeStateLabel(snapshot: RuntimeExecution | undefined): string {
  return runtimeLabelText(runtimeStateLabel(snapshot))
}
