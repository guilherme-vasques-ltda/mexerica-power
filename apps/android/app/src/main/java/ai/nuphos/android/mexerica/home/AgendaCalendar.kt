package ai.nuphos.android.mexerica.home

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

/** The Agenda's date math, in the device's time zone (MEP-413). */
object AgendaCalendar {
    const val MAX_DAYS = 45L

    /** The weeks shown for [month]: whole weeks from [firstDay], so 5 or 6 rows of 7 days. */
    fun monthGrid(month: YearMonth, firstDay: DayOfWeek): List<List<LocalDate>> {
        val start = month.atDay(1).with(TemporalAdjusters.previousOrSame(firstDay))
        val end = month.atEndOfMonth().with(TemporalAdjusters.nextOrSame(firstDay.minus(1)))
        val days = generateSequence(start) { it.plusDays(1) }.takeWhile { !it.isAfter(end) }.toList()
        return days.chunked(7)
    }

    /**
     * The window asked of the server for [month]: the month with the week before and after, at most 45 days
     * (31 + 7 + 7), from midnight to midnight in [zone].
     */
    fun window(month: YearMonth, zone: ZoneId): Pair<Instant, Instant> {
        val from = month.atDay(1).minusDays(7).atStartOfDay(zone).toInstant()
        val to = month.atEndOfMonth().plusDays(8).atStartOfDay(zone).toInstant()
        return from to minOf(to, from.plus(java.time.Duration.ofDays(MAX_DAYS)))
    }

    fun runsByDay(runs: List<CalendarRun>, zone: ZoneId): Map<LocalDate, List<CalendarRun>> =
        runs.groupBy { it.at.atZone(zone).toLocalDate() }.mapValues { (_, day) -> day.sortedBy { it.at } }

    /** The next [count] runs of [automationId] after [now]. */
    fun next(runs: List<CalendarRun>, automationId: String, now: Instant, count: Int = 3): List<Instant> =
        runs.filter { it.automationId == automationId && it.at.isAfter(now) }.map { it.at }.sorted().take(count)

    /** How far into the day [now] is, 0 to 1, for the Day view's "now" line; null on another day. */
    fun nowFraction(day: LocalDate, now: Instant, zone: ZoneId): Float? {
        val local = now.atZone(zone)
        if (local.toLocalDate() != day) return null
        return local.toLocalTime().toSecondOfDay() / 86_400f
    }
}
