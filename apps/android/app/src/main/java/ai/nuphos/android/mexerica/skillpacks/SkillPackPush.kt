package ai.nuphos.android.mexerica.skillpacks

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
 * The phone notice for a skill pack update (MEP-172), sent by the server over FCM with its own `kind`. The text is
 * the app's own, in the app's language; opening it opens the app. An app from before skill packs never shows it.
 */
object SkillPackPush {
    const val KIND = "mexerica-skill-pack"
    private const val CHANNEL = "mexerica_skill_packs"
    private const val TAG = "mexerica-skill-packs"

    /** The pack's name and how many skills can be updated; null when the message cannot be read. */
    fun parse(data: Map<String, String>): Pair<String, Int>? {
        if (data["kind"] != KIND) return null
        val title = data["pack"]?.takeIf { it.isNotBlank() && it.length <= 200 } ?: return null
        val count = data["count"]?.toIntOrNull()?.takeIf { it in 1..1000 } ?: return null
        return title to count
    }

    /** Removes every skill pack notice, as signing out or withdrawing consent removes the account's other ones. */
    fun clear(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications.filter { it.tag == TAG }.forEach { manager.cancel(TAG, it.id) }
    }

    fun post(context: Context, data: Map<String, String>) {
        val (title, count) = parse(data) ?: return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED ||
            !manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(NotificationChannel(
            CHANNEL, context.getString(R.string.mexerica_skill_packs_title), NotificationManager.IMPORTANCE_DEFAULT,
        ))
        if (manager.getNotificationChannel(CHANNEL).importance == NotificationManager.IMPORTANCE_NONE) return
        val home = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(context, 0, home, PendingIntent.FLAG_IMMUTABLE)
        manager.notify(TAG, (data["teamId"].orEmpty() + title).hashCode(), NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.mexerica_skill_packs_update_notice))
            .setContentText("$title · ${context.getString(R.string.mexerica_skill_packs_update_available, count)}")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build())
    }
}
