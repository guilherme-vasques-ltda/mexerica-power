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

    /** The mode the selector draws: on while suspended, else the one in effect. */
    fun shown(session: ChatSession): PermissionMode =
        if (held[session.sessionId] != null) PermissionMode.Bypass else session.permissionMode

    /**
     * A pick in the selector. While suspended the mode in effect is already automatic, so the session
     * would send nothing: the write that turns the stored switch off goes from here. Picking Full
     * Access then changes nothing, as it is already on and nothing here can lift the suspension.
     *
     * What is kept here may be older than the server, so the switch is read again first. A suspension
     * that is gone no longer holds the pick: the session takes the mode now in effect and the pick goes
     * through it, as for any conversation. One that cannot be read counts as still there.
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
        if (now != null && now.suspension == null) {
            session.presetPermissionMode(if (now.inEffect) PermissionMode.Bypass else PermissionMode.Auto)
            return session.updatePermissionMode(mode)
        }
        if (mode != PermissionMode.Auto) return
        try {
            write(token, session.sessionId, false)
            held.remove(session.sessionId)
            session.updatePermissionMode(PermissionMode.Auto)
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            // Still on at the server, so it stays drawn on, with the error any failed change of mode shows.
            session.mexericaShowError(e)
        }
    }
}
