package ai.nuphos.android.mexerica.chatui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UiCatalogTest {
    private val id = Regex("^[a-z0-9]+(-[a-z0-9]+)*@[1-9][0-9]*$")

    @Test
    fun announcedIdsAreCatalogIdsEachOnce() {
        MexericaUiCatalog.announced.forEach { assertTrue(it, id.matches(it)) }
        assertEquals(MexericaUiCatalog.announced.toSet().size, MexericaUiCatalog.announced.size)
    }
}
