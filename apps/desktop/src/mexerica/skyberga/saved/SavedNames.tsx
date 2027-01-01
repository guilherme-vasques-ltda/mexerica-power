// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../../components/ui/button'
import { sky } from '../copy.ts'

import { SaveButton } from './SavedCard'

import type { SavedState } from '../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SendSaved } from './useSaved.ts'

/** In the open bar: each saved request, one click away, and what was just done, to save. */
export function SavedNames({
  state,
  send,
  offer,
}: {
  state: SavedState
  send: SendSaved
  /** The answer above has no button for it. */
  offer: boolean
}) {
  const save = offer && state.now !== null && state.card === null

  if (!state.on || (!state.list.length && !save)) return null

  return (
    <div
      role="group"
      aria-label={sky('Saved requests')}
      className="flex max-h-[92px] flex-wrap gap-1.5 overflow-y-auto px-2.5 pb-0.5 pt-1"
    >
      {state.list.map(({ id, name }) => (
        <Button
          key={id}
          size="xs"
          variant="secondary"
          className="max-w-full"
          onClick={() => void send({ type: 'run', id })}
        >
          <span dir="auto" className="truncate">
            {name}
          </span>
        </Button>
      ))}
      {save && <SaveButton send={send} />}
    </div>
  )
}
