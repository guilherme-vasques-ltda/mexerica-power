// What a new topic starts with (MEP-1539), where the server takes it: the connection and model it
// runs on and a rule for that topic alone. /sidechat opens it only to ask for a model it could not
// settle; nothing starts until the person picks.
import { useId, useState } from 'react'

import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { useModelPlaces, useTopicModels } from './topicModels'

import type { ModelChoice } from './sidechat'
import type { BotTopicCapability, NewBotTopic } from '../../../shared/mexerica/bot-topics'

export type ModelAsk = {
  reason: 'ambiguous' | 'unavailable' | 'refused'
  candidates: ModelChoice[]
}

const BOT_MODEL = 'bot'
const INSTRUCTIONS_MAX = 4000

const valueOf = (choice: ModelChoice) => JSON.stringify([choice.runtimeId, choice.modelId])

function askText(reason: ModelAsk['reason'] | undefined): string {
  // Nobody picked a model here: it is the one the conversation was on that was refused.
  if (!reason) return t('This conversation’s model can no longer be used. Choose another.')
  if (reason === 'ambiguous') return t('More than one connection offers this model. Choose one.')
  if (reason === 'unavailable')
    return t('No connection offers the model you asked for. Choose another.')

  return t('That model can no longer be used here. Choose another.')
}

export function StartTopicDialog({
  teamId,
  capabilities,
  nativeRuntimeId,
  task,
  ask,
  refused = false,
  busy,
  onStart,
  onClose,
}: {
  teamId: string
  capabilities: readonly BotTopicCapability[]
  /** The built-in AI's one connection the server proved for this Bot; its models only there. */
  nativeRuntimeId?: string
  /** The /sidechat task the topic starts with; absent for a blank one. */
  task?: string
  ask?: ModelAsk
  /** The model a blank topic would have started on can no longer be used: one must be picked. */
  refused?: boolean
  busy: boolean
  onStart: (options: NewBotTopic) => void
  onClose: () => void
}) {
  const withModel = capabilities.includes('model')
  const withInstructions = capabilities.includes('instructions') && task === undefined
  const places = useModelPlaces(teamId, nativeRuntimeId)
  const listed = useTopicModels(teamId, places, withModel && !ask)
  const choices = ask?.candidates ?? listed.data ?? []
  // Asked because the model was unclear or refused: nothing is picked for the person.
  const mustPick = Boolean(ask) || refused
  const [picked, setPicked] = useState(mustPick ? '' : BOT_MODEL)
  const [instructions, setInstructions] = useState('')
  const instructionsId = useId()
  const chosen = choices.find((choice) => valueOf(choice) === picked)
  const ready = !busy && (!withModel || picked === BOT_MODEL || chosen !== undefined)
  const options = [
    ...(mustPick ? [] : [{ value: BOT_MODEL, label: t("The Bot's own model") }]),
    ...choices.map((choice) => ({
      value: valueOf(choice),
      // A blank topic names it as the chat's picker does, without the provider it is listed under.
      label: `${task === undefined ? splitProvider(choice.name)[1] : choice.name} · ${choice.place}`,
    })),
  ]

  return (
    <Modal
      open
      appearance="prompt"
      title={task === undefined ? t('Start blank') : t('Start a side chat')}
      description={
        mustPick
          ? askText(ask?.reason)
          : task === undefined
            ? t(
                'Opens an empty conversation with the same Bot and its instructions, without copying other conversations.',
              )
            : t('The task goes to a new topic of this Bot, never to the Bot itself.')
      }
      onClose={busy ? undefined : onClose}
    >
      <form
        className="space-y-3 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!ready) return
          onStart({
            ...(chosen ? { model: { runtimeId: chosen.runtimeId, modelId: chosen.modelId } } : {}),
            ...(withInstructions && instructions.trim()
              ? { instructions: instructions.trim() }
              : {}),
          })
        }}
      >
        {task !== undefined && (
          <p className="line-clamp-3 whitespace-pre-wrap text-[12.5px] text-secondary">{task}</p>
        )}
        {withModel && (
          <div className="space-y-1.5 text-sm text-main">
            <span className="block">{t('Model')}</span>
            <AppSelect
              ariaLabel={t('Model')}
              value={picked}
              onValueChange={setPicked}
              options={options}
              disabled={busy}
              placeholder={listed.isFetching && !ask ? t('Getting model settings…') : t('Select')}
            />
          </div>
        )}
        {withInstructions && (
          <label className="block text-sm text-main" htmlFor={instructionsId}>
            <span className="mb-1.5 block">{t('Instructions for this topic only (optional)')}</span>
            <textarea
              id={instructionsId}
              className={`${fieldClass} block min-h-20 resize-y py-2`}
              maxLength={INSTRUCTIONS_MAX}
              value={instructions}
              disabled={busy}
              onChange={(event) => setInstructions(event.target.value)}
            />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={!ready}>
            {t('Start')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
