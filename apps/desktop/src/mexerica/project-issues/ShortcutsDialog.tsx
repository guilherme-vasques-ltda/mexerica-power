import { Modal } from '../../components/Modal'
import { Kbd } from '../../components/ui/kbd'
import { t } from '../../i18n'

const shortcuts = (): [string, string[]][] => [
  [t('Create issue'), ['c']],
  [t('Next and previous'), ['j', 'k']],
  [t('Open the issue'), ['enter']],
  [t('Change status'), ['s']],
  [t('Change priority'), ['p']],
  [t('Choose assignee'), ['a']],
  [t('Assign to me'), ['i']],
  [t('Add label'), ['l']],
  [t('List or board'), ['b']],
  [t('Filter'), ['f']],
  [t('Search'), ['/']],
  [t('Back'), ['esc']],
  [t('Move a sub-issue'), ['alt+up', 'alt+down']],
  [t('Send the comment'), ['mod+enter']],
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={t('Keyboard shortcuts')} width={400}>
      <div className="px-5 pb-4">
        {' '}
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-[13px]">
          {shortcuts().map(([name, keys]) => (
            <div key={name} className="contents">
              <dt className="text-main">{name}</dt>
              <dd className="flex justify-end gap-1">
                {keys.map((key) => (
                  <Kbd key={key} combo={key} />
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  )
}
