package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.session.AuthSession
import ai.nuphos.android.ui.LocalAuthSession
import ai.nuphos.android.ui.profile.ProfileSheet
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Account → Vault opens the Vault page from the real profile sheet, not only from its content (MEP-658). */
@RunWith(AndroidJUnit4::class)
class ProfileVaultDeviceTest {
    @get:Rule val compose = createComposeRule()
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun theProfileSheetOpensTheVault() {
        val app = context.applicationContext as ai.nuphos.android.NuphosApplication
        val auth = AuthSession(app, app.tokenStore)
        fun set(name: String, value: Any?) = AuthSession::class.java.getDeclaredField(name).also { it.isAccessible = true }.set(auth, value)
        set("token", "synthetic-vault-token")
        set("state\$delegate", androidx.compose.runtime.mutableStateOf<AuthSession.State>(AuthSession.State.SignedIn(NuphosUser.preview)))
        compose.setContent {
            NuphosTheme { CompositionLocalProvider(LocalAuthSession provides auth) { ProfileSheet(NuphosUser.preview, onDismiss = {}) } }
        }
        val title = context.getString(R.string.vault_title)
        compose.onNodeWithTag("profile-account-line-vault").performScrollTo()
        compose.onAllNodesWithText(title)[0].performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText(context.getString(R.string.vault_intro)).fetchSemanticsNodes().isNotEmpty() }
    }
}
