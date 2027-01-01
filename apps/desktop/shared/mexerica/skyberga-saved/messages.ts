// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a window asks about saved requests and what main answers, checked on both sides.
import { oneOf, record } from '../json-shape.ts'

import {
  MAX_SAVED_STEPS,
  SAVED_PROBLEMS,
  index,
  isSavedState,
  isSavedStep,
  list,
  only,
  savedId,
  words,
} from './types.ts'

import type { EditedStep, SavedCommand, SavedReply, SavedState } from './types.ts'

/** Saved requests as a window has them. */
export type SkybergaSavedBridge = {
  /** Null when main did not answer. */
  command: (command: SavedCommand) => Promise<SavedReply | null>
  onState: (listener: (state: SavedState) => void) => () => void
}

const isEdited = (value: unknown): value is EditedStep => {
  const kept = only(value, ['step'])

  if (kept) return isSavedStep(kept.step)
  const written = only(value, ['text'], ['was'])

  return (
    !!written &&
    words(written.text, 2300) &&
    (written.was === undefined || isSavedStep(written.was))
  )
}

const COMMANDS: Record<SavedCommand['type'], (value: unknown) => boolean> = {
  state: (value) => !!only(value, ['type']),
  close: (value) => !!only(value, ['type']),
  replace: (value) => !!only(value, ['type']),
  update: (value) => !!only(value, ['type']),
  askName: (value) => !!only(value, ['type']),
  startOver: (value) => !!only(value, ['type']),
  name: (value) => typeof only(value, ['type', 'name'])?.name === 'string',
  save: (value) => {
    const command = only(value, ['type', 'name', 'steps'], ['id'])

    return (
      !!command &&
      (command.id === undefined || savedId(command.id)) &&
      typeof command.name === 'string' &&
      command.name.length <= 500 &&
      list(command.steps, MAX_SAVED_STEPS, isEdited)
    )
  },
  remove: (value) => savedId(only(value, ['type', 'id'])?.id),
  restore: (value) => savedId(only(value, ['type', 'id'])?.id),
  run: (value) => {
    const command = only(value, ['type', 'id'], ['from'])

    return !!command && savedId(command.id) && (command.from === undefined || index(command.from))
  },
}

export function isSavedCommand(value: unknown): value is SavedCommand {
  const type = record(value)?.type

  return (
    typeof type === 'string' &&
    Object.hasOwn(COMMANDS, type) &&
    COMMANDS[type as SavedCommand['type']](value)
  )
}

export function isSavedReply(value: unknown): value is SavedReply {
  const done = only(value, ['ok', 'state'])

  if (done) return done.ok === true && isSavedState(done.state)
  const failed = only(value, ['ok', 'problem'], ['at'])

  return (
    !!failed &&
    failed.ok === false &&
    oneOf(failed.problem, SAVED_PROBLEMS) &&
    (failed.at === undefined || index(failed.at))
  )
}
