package ai.nuphos.android.mexerica.home

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * An automation's repeat rule in the app's language, built from its cron and time zone with the time in the
 * device's zone, the same zone as the Agenda's runs (MEP-413). A cron it doesn't recognize gives null, and the
 * screen falls back to the server's description.
 */
object AutomationRule {
    sealed interface Rule {
        data class Daily(val time: LocalTime) : Rule
        data class Weekdays(val time: LocalTime) : Rule
        data class OnDays(val days: List<DayOfWeek>, val time: LocalTime) : Rule
        data class Monthly(val day: Int, val time: LocalTime) : Rule
        data class EveryHours(val hours: Int) : Rule
    }

    /** The templates from strings_mexerica_home.xml, so the words follow the app's language. */
    data class Words(
        val daily: String,
        val weekdays: String,
        val onDays: String,
        val monthly: String,
        val everyHour: String,
        val everyHours: String,
        val join: String,
        val joinLast: String,
    )

    private val WORK_WEEK = listOf(DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY)

    fun parse(cron: String?, timeZone: String?, device: ZoneId, today: LocalDate): Rule? {
        val fields = cron?.trim()?.split(Regex("\\s+")) ?: return null
        if (fields.size != 5) return null
        val (minuteField, hourField, dayField, monthField, weekField) = fields
        if (monthField != "*") return null
        val minute = minuteField.toIntOrNull()?.takeIf { it in 0..59 } ?: return null
        if (dayField == "*" && weekField == "*") {
            if (hourField == "*") return Rule.EveryHours(1)
            hourField.removePrefix("*/").takeIf { hourField.startsWith("*/") }?.toIntOrNull()?.takeIf { it in 1..23 }
                ?.let { return Rule.EveryHours(it) }
        }
        val hour = hourField.toIntOrNull()?.takeIf { it in 0..23 } ?: return null
        val source = timeZone?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: return null
        val at = ZonedDateTime.of(today, LocalTime.of(hour, minute), source).withZoneSameInstant(device)
        val shift = ChronoUnit.DAYS.between(today, at.toLocalDate())
        val time = at.toLocalTime()
        return when {
            dayField == "*" && weekField == "*" -> Rule.Daily(time)
            dayField == "*" -> {
                val days = weekDays(weekField)?.map { it.plus(shift) }?.distinct()?.sorted() ?: return null
                if (days == WORK_WEEK) Rule.Weekdays(time) else Rule.OnDays(days, time)
            }
            weekField == "*" && shift == 0L -> dayField.toIntOrNull()?.takeIf { it in 1..31 }?.let { Rule.Monthly(it, time) }
            else -> null
        }
    }

    /** "1-5", "1,3,5", "0", "7", "MON-FRI": the days of a cron's day-of-week field. */
    private fun weekDays(field: String): List<DayOfWeek>? {
        val names = listOf("SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT")
        fun day(token: String): Int? = token.toIntOrNull()?.takeIf { it in 0..7 } ?: names.indexOf(token.uppercase()).takeIf { it >= 0 }
        val days = field.split(",").flatMap { part ->
            val bounds = part.split("-")
            when (bounds.size) {
                1 -> listOf(day(bounds[0]) ?: return null)
                2 -> {
                    val from = day(bounds[0]) ?: return null
                    val to = day(bounds[1]) ?: return null
                    if (from > to) return null
                    (from..to).toList()
                }
                else -> return null
            }
        }
        return days.map { if (it == 0 || it == 7) DayOfWeek.SUNDAY else DayOfWeek.of(it) }.distinct()
    }

    fun describe(rule: Rule, words: Words, locale: Locale): String {
        val clock = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)
        fun format(template: String, vararg args: Any) = String.format(locale, template, *args)
        val text = when (rule) {
            is Rule.Daily -> format(words.daily, rule.time.format(clock))
            is Rule.Weekdays -> format(words.weekdays, rule.time.format(clock))
            is Rule.OnDays -> format(words.onDays, list(rule.days.map { it.getDisplayName(TextStyle.FULL, locale) }, words), rule.time.format(clock))
            is Rule.Monthly -> format(words.monthly, rule.day, rule.time.format(clock))
            is Rule.EveryHours -> if (rule.hours == 1) words.everyHour else format(words.everyHours, rule.hours)
        }
        return text.replaceFirstChar { it.titlecase(locale) }
    }

    private fun list(items: List<String>, words: Words): String =
        if (items.size == 1) items[0]
        else String.format(words.joinLast, items.dropLast(1).reduce { a, b -> String.format(words.join, a, b) }, items.last())
}
