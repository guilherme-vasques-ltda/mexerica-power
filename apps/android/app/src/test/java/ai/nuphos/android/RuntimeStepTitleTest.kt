package ai.nuphos.android

import ai.nuphos.android.ui.agent.runtimeStepTitleRes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RuntimeStepTitleTest {
    @Test fun theModelQuestionReadsInThePersonsLanguage() {
        assertEquals(R.string.agent_signin_select_model, runtimeStepTitleRes("Choose a model"))
        assertNull(runtimeStepTitleRes("Choose a model provider"))
        assertNull(runtimeStepTitleRes(null))
    }
}
