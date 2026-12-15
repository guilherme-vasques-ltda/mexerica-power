import type { ComposerEditor } from './composerControls'

type EditorEvents = Pick<
  Parameters<typeof ComposerEditor>[0],
  'onInput' | 'onKeyDown' | 'onPaste' | 'onCompositionStart' | 'onCompositionEnd'
>

export function editorEvents(
  state: Pick<EditorEvents, 'onCompositionStart' | 'onCompositionEnd'> & { syncEmpty: () => void },
  mentions: {
    onInput: () => void
    onKeyDown: (event: Parameters<NonNullable<EditorEvents['onKeyDown']>>[0]) => boolean
  },
  slash: typeof mentions,
  actions: Pick<EditorEvents, 'onKeyDown' | 'onPaste'>,
): EditorEvents {
  return {
    onInput: () => {
      state.syncEmpty()
      mentions.onInput()
      slash.onInput()
    },
    onKeyDown: (event) => {
      if (!slash.onKeyDown(event) && !mentions.onKeyDown(event)) actions.onKeyDown(event)
    },
    onPaste: actions.onPaste,
    onCompositionStart: state.onCompositionStart,
    onCompositionEnd: () => {
      state.onCompositionEnd()
      slash.onInput()
    },
  }
}
