// No imports: the main process reads agent names too, so the translation is handed in by
// `i18n/index.ts` instead of being imported here.

let translate = (text: string) => text

/** The renderer's translation function; until it is set, names stay in English. */
export function translateEngineNameWith(fn: (text: string) => string): void {
  translate = fn
}

// Names the engine was saved under before it was renamed on screen: the server keeps "Mexerica
// Engine" (numbered, or "in <computer>") and this app once wrote "Built-in engine".
const SAVED_NAME = /^(?:Mexerica Engine|Built-in engine)(?=$| \d+$| in | · )/u

/** The engine that comes with the app, by the name people see in their language. */
export function builtInAiName(): string {
  return translate('Built-in AI')
}

/** A saved name of the engine reads as the built-in AI's; any other name is left as it is. */
export function shownEngineName(label: string): string {
  return label.replace(SAVED_NAME, builtInAiName)
}
