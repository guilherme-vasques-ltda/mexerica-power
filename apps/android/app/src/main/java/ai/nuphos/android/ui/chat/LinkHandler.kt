// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chat

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.DriveLink
import ai.nuphos.android.model.PlanLink
import ai.nuphos.android.session.ConversationLink
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalUriHandler
import androidx.navigation.NavController

/**
 * What a tapped link in a Task or a chat does: a plan opens its page, a Nuphos conversation
 * opens in the app, and anything else opens in the app the system picks. A link no installed app
 * handles (a phone number on a device without a dialer) shows a short message instead of crashing.
 */
@Composable
fun rememberLinkHandler(nav: NavController): (String) -> Unit {
    val uriHandler = LocalUriHandler.current
    val context = LocalContext.current
    val resources = LocalResources.current
    val app = context.applicationContext as NuphosApplication
    return remember(nav, uriHandler, context, resources) {
        { url ->
            val plan = PlanLink.target(url)
            val conversation = ConversationLink.parse(url)
            val drive = DriveLink.parse(url)
            if (plan != null) nav.navigate("plan/${plan.planId}")
            else if (conversation != null) app.conversationLinks.offer(conversation)
            else if (drive != null) app.driveLinks.offer(drive)
            else try {
                uriHandler.openUri(url)
            } catch (_: IllegalArgumentException) {
                // AndroidUriHandler wraps the ActivityNotFoundException of a link no installed app handles.
                android.widget.Toast.makeText(context, resources.getString(R.string.mexerica_about_open_failed), android.widget.Toast.LENGTH_SHORT).show()
            }
        }
    }
}
