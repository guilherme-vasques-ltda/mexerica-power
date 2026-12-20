// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.clock.ClockPreference
import java.time.Instant

enum class HistoryTime {
    ;

    companion object {
        fun format(instant: Instant, now: Instant = Instant.now()): String {
            val seconds = maxOf(0L, now.epochSecond - instant.epochSecond)
            val minutes = (seconds / 60).toInt()
            if (minutes < 1) return Words(R.string.convtext_age_now)
            if (minutes < 60) return Words(R.string.convtext_age_minutes, minutes)
            val hours = minutes / 60
            if (hours < 24) return plural(R.plurals.convtext_age_hours, hours)
            val days = hours / 24
            if (days < 30) return plural(R.plurals.convtext_age_days, days)
            val months = days / 30
            if (months < 12) return plural(R.plurals.convtext_age_months, months)
            return plural(R.plurals.convtext_age_years, months / 12)
        }

        /**
         * A list row's stamp, as Messages dates a chat (and as iOS's `HistoryTime.stamp`): the time today,
         * then Yesterday, the weekday within the week, and a short date after that.
         */
        fun stamp(
            instant: Instant,
            now: Instant = Instant.now(),
            zone: java.time.ZoneId = ClockPreference.zone(),
            locale: java.util.Locale = java.util.Locale.getDefault(),
        ): String {
            val date = instant.atZone(zone).toLocalDate()
            val days = java.time.temporal.ChronoUnit.DAYS.between(date, now.atZone(zone).toLocalDate())
            return when {
                days <= 0 -> ClockPreference.label(instant, zone, locale)
                days == 1L -> Words(R.string.convtext_yesterday)
                days < 7 -> java.time.format.DateTimeFormatter.ofPattern("EEEE", locale).format(date)
                else -> {
                    // The locale's short date, with the year cut to two digits.
                    val pattern = java.time.format.DateTimeFormatterBuilder.getLocalizedDateTimePattern(
                        java.time.format.FormatStyle.SHORT, null, java.time.chrono.IsoChronology.INSTANCE, locale,
                    ).replace(Regex("y+"), "yy")
                    java.time.format.DateTimeFormatter.ofPattern(pattern, locale).format(date)
                }
            }
        }

        private fun plural(id: Int, n: Int) = Words.plural(id, n, n)
    }
}

object ChatTime {
    const val SEPARATOR_SECONDS = 15 * 60L

    fun label(date: Instant, now: Instant = Instant.now()): String {
        val seconds = now.epochSecond - date.epochSecond
        if (seconds < 60) return Words(R.string.convtext_just_now)
        val minutes = (seconds / 60).toInt()
        if (minutes < 60) return Words(R.string.convtext_minutes_ago, minutes)
        val hours = minutes / 60
        if (hours <= 3) return Words(R.string.convtext_hours_ago, hours)
        val zone = ClockPreference.zone()
        val time = ClockPreference.label(date, zone)
        val days = java.time.temporal.ChronoUnit.DAYS.between(
            date.atZone(zone).toLocalDate(),
            now.atZone(zone).toLocalDate(),
        ).toInt()
        return when (days) {
            0 -> time
            1 -> Words(R.string.convtext_yesterday_at, time)
            2 -> Words(R.string.convtext_two_days_ago_at, time)
            else -> {
                val sameYear = date.atZone(zone).year == now.atZone(zone).year
                ClockPreference.label(date, zone, date = if (sameYear) "MMdd" else "yMMdd")
            }
        }
    }

    fun showsTimestamp(date: Instant?, previous: Instant?): Boolean {
        if (date == null) return false
        if (previous == null) return true
        // After a pause or on a new day, as in iMessage.
        val zone = ClockPreference.zone()
        return date.epochSecond - previous.epochSecond > SEPARATOR_SECONDS ||
            date.atZone(zone).toLocalDate() > previous.atZone(zone).toLocalDate()
    }
}
