package ai.nuphos.android.session

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.model.Words
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZonedDateTime
import java.time.temporal.TemporalAdjusters
import java.util.Locale

/** What an Inbox question can be snoozed for, as Desktop offers it. */
enum class SnoozePreset { Hour, Tomorrow, NextMonday }

/**
 * When an Inbox question can be snoozed until, in local time: an hour from [now], tomorrow at 9:00
 * and next Monday at 9:00. On a Sunday those last two are one, offered once.
 */
fun snoozeTimes(now: ZonedDateTime = ZonedDateTime.now()): List<Pair<SnoozePreset, Instant>> {
    val tomorrow = now.toLocalDate().plusDays(1).atTime(9, 0).atZone(now.zone).toInstant()
    val monday = now.toLocalDate().with(TemporalAdjusters.next(DayOfWeek.MONDAY)).atTime(9, 0).atZone(now.zone).toInstant()
    return listOfNotNull(
        SnoozePreset.Hour to now.toInstant().plusSeconds(3_600),
        SnoozePreset.Tomorrow to tomorrow,
        (SnoozePreset.NextMonday to monday).takeIf { monday != tomorrow },
    )
}

/** When a snoozed question comes back: its time today, else its weekday and time. */
fun returnTime(until: Instant, now: ZonedDateTime = ZonedDateTime.now(ClockPreference.zone()), locale: Locale = Locale.getDefault()): String {
    val at = until.atZone(now.zone)
    return ClockPreference.label(until, now.zone, locale, if (at.toLocalDate() == now.toLocalDate()) "" else "EEE")
}

fun snoozeLabel(preset: SnoozePreset, until: Instant): String = when (preset) {
    SnoozePreset.Hour -> Words(R.string.chats_question_snooze_hour)
    SnoozePreset.Tomorrow -> Words(R.string.chats_question_snooze_tomorrow, ClockPreference.label(until))
    SnoozePreset.NextMonday -> Words(R.string.chats_question_snooze_monday, ClockPreference.label(until))
}

/** The most a dismissal's reason may hold: the server refuses a longer one. */
const val DISMISS_REASON_LIMIT = 1_000

/** A dismissal's reason as it is sent: trimmed, within the limit, and null when left empty. */
fun dismissReason(text: String?): String? = text?.trim()?.take(DISMISS_REASON_LIMIT)?.takeIf { it.isNotEmpty() }
