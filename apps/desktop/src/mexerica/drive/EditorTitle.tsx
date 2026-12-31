// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Folder } from 'lucide-react'

import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { Session } from './EditorSession'

export function EditorTitle({ session, wiki }: { session: Session; wiki: boolean }) {
  const { draft, edit, editable, locked } = session

  return (
    <div className="space-y-1 px-5 pt-4 pb-2">
      {editable ? (
        <>
          <InputGroup className="flex items-center rounded-md px-2 py-1">
            <InputGroupInput
              className="text-xl font-semibold text-main"
              value={draft.title}
              readOnly={locked}
              aria-label={t('Document title')}
              placeholder={t('Document title')}
              maxLength={160}
              onChange={(event) => edit({ title: event.target.value })}
            />
          </InputGroup>
          <InputGroup className="flex items-center gap-2 rounded-md px-2 py-1 text-xs text-secondary">
            <Folder className="size-3.5" />
            <InputGroupInput
              aria-label={t('Folder')}
              placeholder={t('Folder (optional)')}
              value={draft.folder}
              readOnly={locked}
              maxLength={256}
              onChange={(event) => edit({ folder: event.target.value })}
            />
          </InputGroup>
        </>
      ) : (
        <h1 className="selectable px-2 text-xl font-semibold break-words text-main">
          {draft.title}
        </h1>
      )}
      {!wiki && draft.template && <p className="px-2 text-xs text-secondary">{t('Template')}</p>}
    </div>
  )
}
