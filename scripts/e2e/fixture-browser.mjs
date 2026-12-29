// The fixture agent's structured click in its isolated browser profile: `look` names the page's
// controls, then `act` clicks the one the scenario names. Both belong to one turn.
import { call } from './fixture-mcp.mjs'

/** Clicks the button or link called `name` in `tab`; the answer is the click's own. */
export async function pressInTab(sessionId, { name, ...target }) {
  const seen = await call(sessionId, 'local_browser', { ...target, action: 'look' })
  const text = (seen.result?.content ?? []).map((part) => part.text ?? '').join('\n')
  const revision = /"revision":\s*"([0-9a-f-]{36})"/.exec(text)?.[1]
  const entry = [...text.matchAll(/\{\s*"ref":[^{}]*\}/g)]
    .map(([json]) => JSON.parse(json))
    .find((item) => item.name === name && ['button', 'link'].includes(item.role))

  if (!revision || !entry) return seen

  return call(sessionId, 'local_browser', {
    ...target,
    action: 'act',
    revision,
    steps: [{ kind: 'click', ref: entry.ref }],
  })
}
