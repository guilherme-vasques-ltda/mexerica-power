package ai.nuphos.android.mexerica.clock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.res.Configuration
import android.content.res.Resources
import android.database.ContentObserver
import android.icu.text.DateTimePatternGenerator
import android.icu.text.SimpleDateFormat
import android.icu.util.TimeZone
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.format.DateFormat
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Date
import java.util.Locale

enum class ClockFormat(val stored: String) {
    System("system"), TwelveHour("12h"), TwentyFourHour("24h");

    fun uses24Hours(system: Boolean): Boolean = when (this) {
        System -> system
        TwelveHour -> false
        TwentyFourHour -> true
    }

    companion object {
        fun parse(raw: String?): ClockFormat = entries.firstOrNull { it.stored == raw } ?: System
    }
}

object ClockPreference {
    const val KEY = "mexerica.clockFormat"
    private var preferences: SharedPreferences? = null
    var format by mutableStateOf(ClockFormat.System)
        private set
    private var system24Hours by mutableStateOf(false)
    /** How the app shows times now, for a server that writes them. */
    val uses24Hours: Boolean get() = format.uses24Hours(system24Hours)
    private var deviceZone by mutableStateOf<ZoneId?>(null)

    fun install(context: Context, appearance: SharedPreferences) {
        if (preferences != null) return
        preferences = appearance
        format = ClockFormat.parse(appearance.all[KEY] as? String)

        fun refresh() {
            val config = Configuration(context.resources.configuration).apply {
                setLocales(Resources.getSystem().configuration.locales)
            }
            system24Hours = DateFormat.is24HourFormat(context.createConfigurationContext(config))
            deviceZone = ZoneId.systemDefault()
        }

        context.contentResolver.registerContentObserver(
            Settings.System.getUriFor(Settings.System.TIME_12_24),
            false,
            object : ContentObserver(Handler(Looper.getMainLooper())) {
                override fun onChange(selfChange: Boolean) = refresh()
            },
        )
        val filter = IntentFilter(Intent.ACTION_TIMEZONE_CHANGED).apply { addAction(Intent.ACTION_LOCALE_CHANGED) }
        androidx.core.content.ContextCompat.registerReceiver(
            context,
            object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) = refresh()
            },
            filter,
            androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        refresh()
    }

    fun set(next: ClockFormat) {
        checkNotNull(preferences).edit().putString(KEY, next.stored).apply()
        format = next
    }

    fun zone(): ZoneId = deviceZone ?: ZoneId.systemDefault()

    fun example(value: ClockFormat, locale: Locale = Locale.getDefault()): String {
        val zone = zone()
        val at = LocalDate.now(zone).atTime(LocalTime.of(14, 30)).atZone(zone).toInstant()
        return label(at, zone, locale, selected = value)
    }

    fun label(
        instant: Instant,
        zone: ZoneId = zone(),
        locale: Locale = Locale.getDefault(),
        date: String = "",
        selected: ClockFormat = format,
    ): String {
        if (preferences == null && selected == ClockFormat.System && date.isEmpty()) {
            return DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale).withZone(zone).format(instant)
        }
        val skeleton = date + if (selected.uses24Hours(system24Hours)) "Hm" else "hm"
        val pattern = DateTimePatternGenerator.getInstance(locale).getBestPattern(skeleton)
        val formatter = SimpleDateFormat(pattern, locale)
        formatter.timeZone = TimeZone.getTimeZone(if (zone is ZoneOffset) "GMT${zone.id}" else zone.id)
        return formatter.format(Date.from(instant))
    }
}
