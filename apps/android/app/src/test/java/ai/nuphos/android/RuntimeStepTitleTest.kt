package ai.nuphos.android

import ai.nuphos.android.data.RuntimeLoginStep
import ai.nuphos.android.ui.agent.runtimeApiKeyVendor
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
    }
}
