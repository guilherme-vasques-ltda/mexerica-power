// A local agent's label comes from the server in English ("Codex in MacBook"). Shown, the agent and
// its computer are joined by a dot instead, which reads the same in every language and is shorter.

/** "Codex in MacBook" as "Codex · MacBook"; any other label as it is. */
export function shownLocalAgentLabel(label: string, computer: string | undefined): string {
  const name = computer?.trim()
  const suffix = name ? ` in ${name}` : ''

  if (!suffix || !label.endsWith(suffix) || label.length === suffix.length) return label

  return `${label.slice(0, -suffix.length)} · ${name}`
}
