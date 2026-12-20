import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { Field } from './ConnectAiParts'
import { ConnectionCapabilities } from './ConnectionCapabilities'
import { SearchableModelSelect } from './SearchableModelSelect'
import { StatusLine } from './StatusLine'

import type { useConnectionChecks } from './verifyKey'

function manualHint(results: ReturnType<typeof useConnectionChecks>['results']) {
  if (results.list === 'restricted')
    return t('This key cannot list models. Enter the name of a model your key allows.')
  if (results.models) return t('The provider returned no models. Enter a model name or try again.')

  return t('Leave it empty to use the models the AI lists.')
}

export function ConnectionChecks({
  checks,
  other,
  name,
  model,
  fixedModel,
  fixedVisible = true,
  choose,
  saving,
  blocked = false,
}: {
  checks: ReturnType<typeof useConnectionChecks>
  other: boolean
  name: string
  model: string
  fixedModel?: string
  fixedVisible?: boolean
  choose: (value: string) => void
  saving: boolean
  blocked?: boolean
}) {
  const { results, ready, check, busy, selected, toolsAllowed, protocol, setCustom } = checks
  const disabled = busy || saving || blocked
  const listed = checks.listed
  const change = (value: string) => {
    checks.clearTool()
    choose(value)
  }

  return (
    <div className="space-y-2.5">
      {other && (
        <Field label={t('Protocol')}>
          <AppSelect
            ariaLabel={t('Protocol')}
            disabled={disabled}
            value={protocol}
            onValueChange={(value) => {
              setCustom(value === 'anthropic-messages' ? value : 'openai-chat')
            }}
            options={[
              { value: 'openai-chat', label: t('OpenAI Chat Completions') },
              { value: 'anthropic-messages', label: t('Anthropic Messages') },
            ]}
          />
        </Field>
      )}
      <p className="text-xs text-secondary">
        {t('Fetch models and test your key before saving. Testing tools is optional.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="neutral"
          disabled={!ready || disabled}
          onClick={() => void check('list')}
        >
          {t('Fetch models')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="neutral"
          disabled={!ready || disabled}
          onClick={() => void check('key')}
        >
          {t('Test key')}
        </Button>
      </div>
      <StatusLine
        status={results.list}
        name={name}
        success={t('{count} models listed by {name}.', { count: listed.length, name })}
      />
      <StatusLine
        status={
          results.key === 'restricted' && results.list === 'restricted' ? undefined : results.key
        }
        name={name}
        success={t('Key accepted')}
      />
      {fixedModel && (
        <div className="text-xs text-secondary">
          {t('Model')}: {fixedModel}
        </div>
      )}
      {!fixedModel && listed.length > 0 && (
        <Field label={t('Model')}>
          <SearchableModelSelect
            disabled={disabled}
            value={selected}
            onChange={change}
            models={listed}
          />
        </Field>
      )}
      {!fixedModel && !listed.length && (other || results.models) && (
        <Field label={t('Model (optional)')} hint={manualHint(results)}>
          <input
            spellCheck={false}
            disabled={disabled}
            value={model}
            maxLength={200}
            onChange={(event) => change(event.target.value.trim())}
            className={inputClasses}
          />
        </Field>
      )}
      <Button
        type="button"
        size="sm"
        variant="neutral"
        disabled={!ready || disabled || !toolsAllowed || !fixedVisible || results.key === 'key'}
        onClick={() => void check('tools')}
      >
        {t('Test tools')}
      </Button>
      <StatusLine
        status={results.tools}
        name={name}
        success={t('The model requested the test tool. No tool was run.')}
      />
      <ConnectionCapabilities summary={checks.summary} model={fixedModel ?? checks.shownModel} />
    </div>
  )
}
