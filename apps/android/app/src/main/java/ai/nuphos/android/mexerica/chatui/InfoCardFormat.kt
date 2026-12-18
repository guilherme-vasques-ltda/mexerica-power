package ai.nuphos.android.mexerica.chatui

import ai.nuphos.android.data.JsonValue
import java.text.NumberFormat
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** A number in the app's language; text the Bot wrote stays as it wrote it. */
fun formatStatValue(value: JsonValue, locale: Locale): String {
    val number = value.numberValue ?: return value.stringValue.orEmpty()
    return NumberFormat.getInstance(locale).apply { maximumFractionDigits = 2 }.format(number)
}

/** A date in the app's language; a date-only value keeps its day, and anything else stays as written. */
fun formatAsOf(value: String, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String {
    val format = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale)
    return runCatching { LocalDate.parse(value).format(format) }
        .recoverCatching { OffsetDateTime.parse(value).atZoneSameInstant(zone).toLocalDate().format(format) }
        .getOrDefault(value)
}
