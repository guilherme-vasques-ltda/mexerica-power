package ai.nuphos.android

import ai.nuphos.android.data.RuntimeLoginStep
import ai.nuphos.android.ui.agent.runtimeApiKeyVendor
import ai.nuphos.android.ui.agent.runtimeFailureRes
import ai.nuphos.android.ui.agent.runtimeStepTitleRes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RuntimeStepTitleTest {
    @Test fun theModelQuestionReadsInThePersonsLanguage() {
        assertEquals(R.string.agent_signin_select_model, runtimeStepTitleRes("Choose a model"))
        assertEquals(R.string.agent_signin_select_model_provider, runtimeStepTitleRes("Choose a model provider"))
        assertNull(runtimeStepTitleRes("choose a model provider"))
        assertNull(runtimeStepTitleRes(null))
    }

    @Test fun theKeyQuestionKeepsTheProviderName() {
        assertEquals("Google Gemini", runtimeApiKeyVendor(RuntimeLoginStep("input", "Google Gemini API key", secret = true)))
        assertNull(runtimeApiKeyVendor(RuntimeLoginStep("input", "Google Gemini API key")))
        assertNull(runtimeApiKeyVendor(RuntimeLoginStep("input", "API key", secret = true)))
        assertNull(runtimeApiKeyVendor(RuntimeLoginStep("input", "Model ID", secret = true)))
        assertEquals("Z.AI", runtimeApiKeyVendor(RuntimeLoginStep("input", "Z.AI API key", secret = true)))
        for (sentence in listOf("Anthropic refused this key. Paste the API key again.", "Paste it here: API key", "gemini-2.5-pro"))
            assertNull(runtimeApiKeyVendor(RuntimeLoginStep("input", sentence, secret = true)))
        assertNull(runtimeStepTitleRes("gemini-2.5-pro"))
    }

    @Test fun piFailureReadsInThePersonsLanguage() {
        assertEquals(R.string.agent_signin_pi_failed,
            runtimeFailureRes("Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one."))
        assertEquals(R.string.agent_signin_not_finished, runtimeFailureRes("Key refused"))
        assertEquals(R.string.agent_signin_not_finished, runtimeFailureRes(null))
    }
}
