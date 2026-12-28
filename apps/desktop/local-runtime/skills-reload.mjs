// Serialized into the adapter with `.toString()`, so it must stay self-contained:
// no top-level imports and no references outside its own body.
//
// Claude Code reads plugin skills once, when a session starts. A skill added, changed or
// removed while the conversation runs (skill_create, or a teammate's edit) reached
// the disk with the next sync but neither ran nor showed in the composer's `/` menu
// until a new conversation. So after a sync that moved the revision, this has the session
// reload its plugins and list its commands again (ACP `available_commands_update`).
//
// `team` is what the session was opened on (team-skills.mjs): `revision` is on disk,
// `loaded` the one the session has read, `intact` the check that the files are still those
// downloaded. Files that fail it are not reloaded: a skill can carry hooks and allowed
// tools. A busy session reloads nothing; the next sync tries again. Resolves true once a
// reload was served.
export async function nuphosReloadSkillPlugins(agent, sessionId, team, options = {}) {
  if (!team || !sessionId) return false
  if (team.reloading) return team.reloading
  const run = async () => {
    const { revision } = team

    if (!revision || revision === team.loaded) return false
    const query = agent?.sessions?.[sessionId]?.query

    if (typeof query?.reloadPlugins !== 'function') return false
    if (!(await team.intact())) return false
    const attempts = options.attempts ?? 1

    for (let attempt = 1; ; attempt += 1) {
      try {
        await query.reloadPlugins({ refuseIfBusy: true })
        break
      } catch {
        // A turn that just settled may still be ending.
        if (attempt >= attempts) return false
        await new Promise((resolve) => setTimeout(resolve, options.retryMs ?? 1_000))
      }
    }
    team.loaded = revision
    await agent.sendAvailableCommandsUpdate?.(sessionId)

    return true
  }

  team.reloading = run()
    .catch(() => false)
    .finally(() => {
      team.reloading = undefined
    })

  return team.reloading
}
