import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { ChatEngine } from './ChatEngineRow'

/** The runtime the model picker offers first: only where the composer can change it. */
export function chatEngine(
  control: RuntimeControl | undefined,
  onOpen: () => void,
): ChatEngine | undefined {
  if (!control?.value || control.statusOnly || !control.onSelect) return undefined

  return { control, onOpen }
}

/** The composer's model picker, offering the chat's runtime above its models. */
export function withEngine(
  picker: ModelControl,
  runtime: RuntimeControl | undefined,
  openRuntimes: (open: boolean) => void,
): ModelControl {
  const engine = chatEngine(runtime, () => openRuntimes(true))

  return engine ? { ...picker, engine } : picker
}
