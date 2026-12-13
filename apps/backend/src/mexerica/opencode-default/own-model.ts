// OpenCode's own default is the free third-party model it ships with. A Bot never starts on a model
// nobody chose, so the runtime asks for a choice before the first message when that is all there is
// (apps/runtime/image/mexerica/opencode-model-choice.mjs). The pickers must not show it as chosen.

const OWN_PROVIDER = 'opencode/'

/** Whether a runtime's reported model is OpenCode's own default, which nobody picked. */
export const isOpenCodeOwnModel = (model: string | undefined): boolean =>
  typeof model === 'string' && model.startsWith(OWN_PROVIDER)
