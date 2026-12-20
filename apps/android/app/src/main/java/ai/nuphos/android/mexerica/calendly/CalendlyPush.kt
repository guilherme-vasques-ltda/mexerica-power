package ai.nuphos.android.mexerica.calendly

import ai.nuphos.android.MainActivity
import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.clock.ClockPreference
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.Locale

/**
 * A Calendly booking notice (MEP-1287): a new booking, a cancel or a reschedule on one of the person's accounts, sent
 * by the server over FCM with its own `kind`, already worded in the person's language. Opening it opens the app. An app
 * from before these notices never shows them.
 */
object CalendlyPush {
    const val KIND = "mexerica-calendly"
    private const val CHANNEL = "mexerica_calendly"
    private const val TAG = "mexerica-calendly"

    /** The title and line to show; null when the message cannot be read. */
    fun parse(
        data: Map<String, String>,
        clock: (Instant, ZoneId, Locale) -> String = { at, zone, locale ->
            ClockPreference.label(at, zone, locale, date = "MMMdEEE")
        },
    ): Pair<String, String>? {
        if (data["kind"] != KIND) return null
        val title = data["title"]?.takeIf { it.isNotBlank() && it.length <= 200 } ?: return null
        val body = data["body"]?.takeIf { it.length <= 500 } ?: return null
        return title to (clockBody(data["mexericaClock"], body, clock) ?: body)
    }

    private fun clockBody(raw: String?, body: String, clock: (Instant, ZoneId, Locale) -> String): String? {
        if (raw == null || raw.toByteArray().size > 700) return null
        val fields = JsonValue.parse(raw) ?: return null
        val sent = fields["time"]?.stringValue?.takeIf { it.isNotEmpty() && body.endsWith(it) } ?: return null
        val start = fields["start"]?.stringValue ?: return null
        val zone = runCatching { ZoneId.of(fields["zone"]?.stringValue ?: "") }.getOrDefault(ZoneOffset.UTC)
        val locale = fields["language"]?.stringValue?.let(Locale::forLanguageTag) ?: Locale.ENGLISH
        return runCatching {
            val current = clock(Instant.parse(start), zone, locale)
            val before = fields["before"]?.stringValue?.let { clock(Instant.parse(it), zone, locale) }
            val time = if (before == null) current else "$before → $current"
            (body.dropLast(sent.length) + time).takeIf { it.length <= 500 }
        }.getOrNull()
    }

    /** Removes every Calendly notice, as signing out or withdrawing consent removes the account's other ones. */
    fun clear(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications.filter { it.tag == TAG }.forEach { manager.cancel(TAG, it.id) }
    }

    fun post(context: Context, data: Map<String, String>) {
        val (title, body) = parse(data) ?: return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED ||
            !manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Calendly", NotificationManager.IMPORTANCE_DEFAULT))
        if (manager.getNotificationChannel(CHANNEL).importance == NotificationManager.IMPORTANCE_NONE) return
        val home = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(context, 0, home, PendingIntent.FLAG_IMMUTABLE)
        manager.notify(TAG, (data["collapseId"] ?: (title + body)).hashCode(), NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build())
    }
}
