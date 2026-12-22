import { t } from '../../i18n'

/** What a person reads for the reason of a check result; the server's code never shows. */
export function readsReasonText(reason: string): string {
  switch (reason) {
    case 'condition_met':
      return t('Something changed.')
    case 'no_change':
      return t('Nothing changed.')
    case 'baseline_recorded':
      return t('First check: it noted where things stand.')
    case 'reads_gates_disabled':
      return t('Checks by reads are turned off on this server.')
    case 'owner_consent_missing':
    case 'owner_consent_revoked':
      return t('Your permission for this check is missing. Save the check again to give it.')
    case 'destination_shared':
      return t('The check needs a conversation that only you can read.')
    case 'target_not_accessible':
      return t('A conversation or task in the check is not available to you.')
    case 'area_disabled':
      return t('Notes or Tasks are turned off for you.')
    case 'read_failed':
    case 'timeout':
      return t('The read failed or took too long.')
    default:
      return t('The check could not run.')
  }
}
