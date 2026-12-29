import { t } from '../../i18n'

/** Why the Agent asks. It wrote this, so the label keeps it from passing for the app's own words. */
export function AgentReason({ text }: { text: string }) {
  return (
    <>
      {t('Reason given:')} <bdi>“{text}”</bdi>
    </>
  )
}
