import { t } from '../../i18n/index.ts'

/**
 * A person whose account was deleted (MEP-1272): the server marks them `removed` and keeps no
 * name, address or photo, so the app names them in its own language.
 */
export const removedPersonName = () => t('Removed person')

/** The name to show for someone the server may mark as removed. */
export function personName(person: { name: string; removed?: true }): string {
  return person.removed ? removedPersonName() : person.name
}
