import { t } from '../../i18n/index.ts'

/** One operation a card names, in words; an unknown one gets a generic description. */
export function operationLabel(operation: string): string {
  const known: Record<string, string> = {
    create_event: t('Add an event'),
    update_event: t('Change an event'),
    delete_event: t('Delete an event'),
    create_reminder: t('Add a reminder'),
    update_reminder: t('Change or complete a reminder'),
    delete_reminder: t('Delete a reminder'),
    create_note: t('Add a note'),
    current_location: t('Read your approximate location once'),
  }

  return known[operation] ?? t('Change something in this app')
}
