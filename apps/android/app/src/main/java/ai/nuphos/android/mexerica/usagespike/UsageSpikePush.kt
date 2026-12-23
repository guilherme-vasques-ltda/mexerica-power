package ai.nuphos.android.mexerica.usagespike

import ai.nuphos.android.MainActivity
import ai.nuphos.android.R
import ai.nuphos.android.notifications.LocalNotificationTarget
import ai.nuphos.android.notifications.LocalNotifications
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.app.NotificationCompat

/**
 * The day's one notice that the person's use is far above their normal (MEP-1775), sent by the server over FCM with
 * its own `kind`, already worded in the person's language. Opening it opens the conversation that weighed most, or the
 * app when there is none to name. An app from before this notice never shows it.
 */
object UsageSpikePush {
    const val KIND = "mexerica-usage-spike"
    private const val CHANNEL = "mexerica_usage_spike"
    private const val TAG = "mexerica-usage-spike"

    data class Notice(val title: String, val body: String, val target: LocalNotificationTarget?)

    /** What to show; null when the message cannot be read. */
    fun parse(data: Map<String, String>): Notice? {
        if (data["kind"] != KIND) return null
        val title = data["title"]?.takeIf { it.isNotBlank() && it.length <= 200 } ?: return null
        val body = data["body"]?.takeIf { it.length <= 1000 } ?: return null
        val account = data["accountId"] ?: return Notice(title, body, null)
        return Notice(title, body, LocalNotificationTarget.from(account, data["teamId"], data["conversationId"]))
    }

    /** Removes it, as signing out or withdrawing consent removes the account's other notices. */
    fun clear(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications.filter { it.tag == TAG }.forEach { manager.cancel(TAG, it.id) }
    }

    fun post(context: Context, data: Map<String, String>) {
        val notice = parse(data) ?: return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED ||
            !manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(NotificationChannel(
            CHANNEL, context.getString(R.string.mexerica_usage_spike_channel), NotificationManager.IMPORTANCE_DEFAULT,
        ))
        if (manager.getNotificationChannel(CHANNEL).importance == NotificationManager.IMPORTANCE_NONE) return
        val open = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        notice.target?.let {
            open.setAction(LocalNotifications.ACTION)
                .setData(Uri.Builder().scheme("nuphos-local").authority("conversation")
                    .appendPath(it.accountId).appendPath(it.teamId).appendPath(it.sessionId).build())
                .putExtra(LocalNotifications.ACCOUNT, it.accountId)
                .putExtra(LocalNotifications.TEAM, it.teamId)
                .putExtra(LocalNotifications.SESSION, it.sessionId)
        }
        val tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(TAG, 0, NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(notice.title)
            .setContentText(notice.body)
            // Opens in full, so the line that says it is an estimate is never cut off.
            .setStyle(NotificationCompat.BigTextStyle().bigText(notice.body))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build())
    }
}
