/**
 * The engines a turn started from a live call may run on. A request said in a call is run without
 * Full Access, and that only means something on an engine that then really asks before it acts, or
 * refuses. Which engines do is not assumed from their name or from the voice provider: an engine
 * enters this list here, in code, after it was proven to ask. The runtime must also announce the
 * matching restricted profile on the connection used to open the disposable session.
 */
export const provenVoiceEngines = (): readonly string[] => ['claude-code']
