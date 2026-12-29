import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** What Connectors could not read now, each in a sentence, with one way to read it all again. */
export function CatalogNotice({ texts, retry }: { texts: readonly string[]; retry: () => void }) {
  if (texts.length === 0) return null

  return (
    <div className="plugin-notice" role="status">
      {texts.map((text) => (
        <p key={text}>{text}</p>
      ))}
      <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={retry}>
        {t('Retry')}
      </Button>
    </div>
  )
}
