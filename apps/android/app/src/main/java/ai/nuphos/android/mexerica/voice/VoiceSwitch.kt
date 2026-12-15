package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.model.PermissionMode
import ai.nuphos.android.session.ChatSession
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.CancellationException

/**
 * The Full Access selector of a conversation whose switch a live call suspended. Two states are kept
 * apart: the mode in effect stays in [ChatSession.permissionMode], read from `bypass` alone, and is
 * the only one a send or a new conversation ever uses; what is here only draws the selector as on,
 * so that it can be turned off for real.
 */
object VoiceSwitch {
    /** What the server last said suspends each conversation's switch. Never sent anywhere. */
    private val held = mutableStateMapOf<String, VoiceSuspension>()

    fun suspension(sessionId: String): VoiceSuspension? = held[sessionId]

    internal fun note(sessionId: String, suspension: VoiceSuspension?) {
        if (suspension == null) held.remove(sessionId) else held[sessionId] = suspension
    }

    /** Reads the switch again and keeps what suspends it; an answer that does not tell leaves what was kept. */
    internal suspend fun refresh(sessionId: String, token: String, read: suspend (String, String) -> VoiceSwitchAnswer = { t, id -> readVoiceSwitch(t, id) }) {
        val now = try { read(token, sessionId) } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        note(sessionId, now.suspension)
    }

    /** The mode the selector draws: on while suspended, else the one in effect. */
    fun shown(session: ChatSession): PermissionMode =
        if (held[session.sessionId] != null) PermissionMode.Bypass else session.permissionMode

    /**
     * A pick in the selector. While suspended the mode in effect is already automatic, so the session
     * would send nothing: the write that turns the stored switch off goes from here. Picking Full
     * Access then changes nothing, as it is already on and nothing here can lift the suspension.
     *
     * What is kept here may be older than the server, so the switch is read again first. A suspension
     * that is gone no longer holds the pick: the session takes the mode now in effect, and a pick that
     * differs is written from here, since the answer shows the server has the conversation even when
     * it has no message yet, where the session would send nothing. One that cannot be read, or whose
     * answer does not tell, counts as still there.
     *
     * Turning Full Access on from here asks what the session asks for any change of mode, at the
     * moment of the write, as the account's access may have gone while the switch was read: without
     * it nothing is sent and nothing is said. Turning it off does not ask again.
     */
    suspend fun choose(
        session: ChatSession,
        mode: PermissionMode,
        token: String?,
        write: suspend (String, String, Boolean) -> Unit = AgentChatApi::setBypass,
        read: suspend (String, String) -> VoiceSwitchAnswer = { t, id -> readVoiceSwitch(t, id) },
    ) {
        if (held[session.sessionId] == null) return session.updatePermissionMode(mode)
        if (token == null || !session.canManage) return
        val now = try { read(token, session.sessionId) } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
        if (now != null) note(session.sessionId, now.suspension)
        val lifted = now != null && now.suspension == null
        if (lifted) {
            val inEffect = if (now.inEffect) PermissionMode.Bypass else PermissionMode.Auto
            session.presetPermissionMode(inEffect)
            if (mode == inEffect) return
        } else if (mode != PermissionMode.Auto) return
        if (mode == PermissionMode.Bypass && !session.canManage) return
        try {
            write(token, session.sessionId, mode == PermissionMode.Bypass)
            held.remove(session.sessionId)
            session.presetPermissionMode(mode)
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            // The server keeps what it had, so what is drawn stays, with the error any failed change of mode shows.
            session.mexericaShowError(e)
        }
    }
}
