package ai.nuphos.android.mexerica

import org.junit.Assert.assertFalse
import org.junit.Test

class MexericaVisualizeTest {
    private val page = "<div>chart</div>"

    @Test fun theViewerIsOff() = assertFalse(MexericaVisualize.ENABLED)

    @Test fun aVisualizeBlockStaysCode() {
        assertFalse(MexericaVisualize.runs("nuphos-visualize", page))
        assertFalse(MexericaVisualize.runs("visualize", page))
    }
}
