// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronDown } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { instructionExample, SAMPLE_START } from './instructionExample'

import type { MailExample } from './instructionExample'

type Props = {
  value: string
  name: string
  mail: boolean
  invalid: boolean
  onChange: (value: string) => void
}

export function TriggerInstructions({ value, name, mail, invalid, onChange }: Props) {
  const fieldId = useId()
  const exampleId = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const picked = useRef(false)
  const [visible, setVisible] = useState(false)

  function insert(path: string) {
    const area = field.current

    if (!area) return
    picked.current = true
    const marker = `{{${path}}}`
    const { selectionStart, selectionEnd } = area
    const next = selectionStart + marker.length

    onChange(value.slice(0, selectionStart) + marker + value.slice(selectionEnd))
    requestAnimationFrame(() => field.current?.setSelectionRange(next, next))
  }

  return (
    <div className="space-y-1">
      <label htmlFor={fieldId} className="text-secondary">
        {t('Instructions')}
      </label>
      <textarea
        ref={field}
        id={fieldId}
        className={`${fieldClass} block min-h-20 resize-y py-2`}
        required
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Menu
          onOpenChange={(open) => {
            if (open) picked.current = false
          }}
          onOpenChangeComplete={(open) => {
            if (!open && picked.current) field.current?.focus()
          }}
        >
          <MenuTrigger
            render={
              <Button type="button" variant="secondary" size="xs">
                {t('Insert field')}
                <ChevronDown size={14} />
              </Button>
            }
          />
          <MenuContent finalFocus={() => !picked.current}>
            <MenuItem onClick={() => insert('trigger.name')}>{t('Automation name')}</MenuItem>
            <MenuItem onClick={() => insert('trigger.firedAt')} title={SAMPLE_START}>
              {t('Start time')}
            </MenuItem>
            {mail && (
              <MenuItem onClick={() => insert('payload.message_id')}>{t('Message code')}</MenuItem>
            )}
          </MenuContent>
        </Menu>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={visible}
          aria-controls={visible ? exampleId : undefined}
          onClick={() => setVisible(!visible)}
        >
          {visible ? t('Close preview') : t('View example')}
        </Button>
      </div>
      {visible && <Example id={exampleId} name={name} value={value} mail={mail} />}
    </div>
  )
}

function Example({
  id,
  name,
  value,
  mail,
}: Pick<Props, 'name' | 'value' | 'mail'> & { id: string }) {
  const [messages, setMessages] = useState<MailExample>('one')
  const parts = instructionExample(value, name, mail ? messages : undefined)
  const missing = parts.some((part) => part.kind === 'missing')

  return (
    <div id={id} className="space-y-2 rounded-lg bg-surface-panel p-3 text-xs text-secondary">
      <p>{t('Sample data. Nothing is saved or run.')}</p>
      {mail && (
        <AppSelect
          size="sm"
          ariaLabel={t('Example')}
          value={messages}
          options={[
            { value: 'one', label: t('One message') },
            { value: 'many', label: t('Several messages together') },
          ]}
          onValueChange={(next) => setMessages(next === 'many' ? 'many' : 'one')}
        />
      )}
      <div role="status" className="space-y-1">
        <p
          dir="auto"
          className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-[13px] text-primary"
        >
          {parts.length === 0 && t('Enter instructions for the Bot.')}
          {parts.map((part) => {
            if (part.kind === 'missing')
              return (
                <mark
                  key={part.at}
                  className="bg-transparent font-medium text-status-warning underline decoration-dotted underline-offset-2"
                >
                  {part.text}
                </mark>
              )
            if (part.kind === 'value')
              return (
                <bdi key={part.at} className="font-medium">
                  {part.text}
                </bdi>
              )

            return <span key={part.at}>{part.text}</span>
          })}
        </p>
        {missing && (
          <p className="text-status-warning">
            {mail &&
            messages === 'many' &&
            parts.some((part) => part.kind === 'missing' && part.path === 'payload.message_id')
              ? t('Several messages have no single code. Check the underlined fields.')
              : t('The underlined fields have no value in this example.')}
          </p>
        )}
      </div>
    </div>
  )
}
