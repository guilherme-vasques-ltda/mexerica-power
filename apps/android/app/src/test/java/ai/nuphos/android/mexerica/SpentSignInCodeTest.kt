package ai.nuphos.android.mexerica

import ai.nuphos.android.ui.login.EmailLoginContent
import ai.nuphos.android.ui.theme.NuphosTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** MEP-844: a code the server already spent leaves the field when the sign-in ends in an error. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class SpentSignInCodeTest {
    @get:Rule val compose = createComposeRule()
    private val busy = mutableStateOf(false)
    private val error = mutableStateOf<String?>(null)
    private val submitted = mutableListOf<String>()
    private var requests = 0
    private var requestFails = false
    private var failAtOnce: String? = null

    private fun openCodeScreen() {
        compose.setContent {
            NuphosTheme {
                Surface {
                    EmailLoginContent(busy.value, error.value,
                        onSubmit = { _, code ->
                            submitted += code
                            busy.value = true
                            failAtOnce?.let { busy.value = false; error.value = it }
                        },
                        onPasswordSubmit = { _, _ -> },
                        onCancel = { busy.value = false },
                        onDismissError = { error.value = null },
                        requestCode = { requests++; if (requestFails) error("offline") },
                    )
                }
            }
        }
        compose.onNodeWithText("Email address").performTextInput("fixture@example.com")
        compose.onNodeWithText("Continue").performScrollTo().performClick()
    }

    private fun code() = compose.onNodeWithContentDescription("6-digit email code")
    private fun waitForCodeScreen() =
        compose.waitUntil { compose.onAllNodesWithText("Check your email").fetchSemanticsNodes().isNotEmpty() }

    @Test fun aFailedSignInClearsTheSpentCodeKeepsTheErrorAndTakesANewOne() {
        openCodeScreen()
        waitForCodeScreen()
        code().performTextInput("123456")
        compose.waitUntil { submitted.size == 1 }
        compose.runOnIdle { busy.value = false; error.value = "Could not finish signing in" }
        code().assertTextEquals("", includeEditableText = true)
        code().assertIsFocused()
        compose.onNodeWithText("Could not finish signing in").assertExists()
        compose.onNodeWithText("Sign in").assertIsNotEnabled()
        code().performTextInput("654321")
        compose.waitUntil { submitted.size == 2 }
        assertEquals(listOf("123456", "654321"), submitted)
    }

    @Test fun aSignInThatFailsBeforeTheNextFrameStillClearsTheCode() {
        failAtOnce = "Could not finish signing in"
        openCodeScreen()
        waitForCodeScreen()
        code().performTextInput("123456")
        compose.waitForIdle()
        code().assertTextEquals("", includeEditableText = true)
        compose.onNodeWithText("Could not finish signing in").assertExists()
    }

    @Test fun aCodeThatCouldNotBeRequestedIsNotReadAsASubmittedOne() {
        requestFails = true
        openCodeScreen()
        compose.waitUntil { requests == 1 }
        compose.waitForIdle()
        compose.onNodeWithText("Email address").assertExists()
        compose.onNodeWithText("Check your email").assertDoesNotExist()
        assertEquals(emptyList<String>(), submitted)
    }
}
