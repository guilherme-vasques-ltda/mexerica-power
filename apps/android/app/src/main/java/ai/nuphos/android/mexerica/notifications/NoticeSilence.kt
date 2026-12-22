package ai.nuphos.android.mexerica.notifications

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Duration
import java.time.Instant
import java.time.LocalTime
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException

/**
 * The person's "Do not disturb" as the server keeps it (`/mexerica-silence`): one per account, for
 * every device. The server decides what rings; the app only shows it and changes it.
 */
sealed interface NoticeSilence {
    data object Off : NoticeSilence
    data object ByHand : NoticeSilence
    data class Until(val end: Instant) : NoticeSilence

    enum class Choice(val raw: String) {
        OneHour("one_hour"), TwoHours("two_hours"), Morning("morning"), Manual("manual"), Off("off")
    }

    /** What is in force at [now]: an end that passed, or further than any choice reaches, is off. */
    fun active(now: Instant): NoticeSilence = when (this) {
        is Until -> if (end > now && Duration.between(now, end) <= LONGEST) this else Off
        else -> this
    }

    companion object {
        private val LONGEST: Duration = Duration.ofHours(25)

        fun parse(body: String): NoticeSilence = when (val until = JsonValue.parse(body)?.get("silencedUntil")?.stringValue) {
            null -> Off
            "manual" -> ByHand
            else -> runCatching { Until(Instant.parse(until)) }.getOrDefault(Off)
        }

        /** The next 8:00 on this phone, as the server counts it for the time zone sent with the choice. */
        fun morning(now: ZonedDateTime): Instant {
            val today = now.toLocalDate().atTime(LocalTime.of(8, 0)).atZone(now.zone)
            return (if (today > now) today else now.toLocalDate().plusDays(1).atTime(8, 0).atZone(now.zone)).toInstant()
        }
    }
}

internal typealias NoticeSilenceSend = suspend (method: String, body: JsonValue?) -> String

internal class NoticeSilenceModel(private val send: NoticeSilenceSend) {
    constructor(token: String) : this({ method, body -> AgentChatApi.send(method, "mexerica-silence", token, body = body) })

    /** Null until the server answers; an older one has no such route and the group stays hidden. */
    var silence by mutableStateOf<NoticeSilence?>(null)
        private set
    var loadFailed by mutableStateOf(false)
        private set
    var saveFailed by mutableStateOf(false)
        private set
    var saving by mutableStateOf(false)
        private set

    val offered: Boolean get() = silence != null || loadFailed

    suspend fun load(now: Instant = Instant.now()) {
        loadFailed = false
        try {
            silence = NoticeSilence.parse(send("GET", null)).active(now)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            loadFailed = (error as? AgentChatApi.Conflict.Other)?.status != 404
        }
    }

    /** A change that is not saved leaves the previous silence in place. */
    suspend fun choose(choice: NoticeSilence.Choice, timeZone: String, now: Instant = Instant.now()) {
        if (saving) return
        saving = true
        saveFailed = false
        try {
            silence = NoticeSilence.parse(send("PUT", JsonValue.obj(
                "choice" to JsonValue.Str(choice.raw), "timeZone" to JsonValue.Str(timeZone)))).active(now)
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            saveFailed = true
        } finally {
            saving = false
        }
    }

    fun refresh(now: Instant = Instant.now()) {
        silence = silence?.active(now)
    }
}
