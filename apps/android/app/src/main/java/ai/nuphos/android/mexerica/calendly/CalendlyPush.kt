package ai.nuphos.android.mexerica.calendly

import ai.nuphos.android.MainActivity
import ai.nuphos.android.R
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat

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
    fun parse(data: Map<String, String>): Pair<String, String>? {
        if (data["kind"] != KIND) return null
        val title = data["title"]?.takeIf { it.isNotBlank() && it.length <= 200 } ?: return null
        val body = data["body"]?.takeIf { it.length <= 500 } ?: return null
        return title to body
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
