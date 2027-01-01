// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.*
import org.junit.Assert.*
import org.junit.Test

class SentAttachmentsTest {
    private val id = "0123456789abcdef01234567"
    private fun instruction(names: String = "photo.jpg, report.txt", count: Int = 2) =
        "[The user uploaded $count file(s) to the Nuphos file-transfer store (transfer group $id): $names. To work with them, load the file-transfer skill and pull them into the sandbox: bash skills/file-transfer/scripts/transfer-pull.sh \"\$TEAM\" $id ./uploads]"
    private fun structured(wrapped: Boolean) = ChatPart.Other(JsonValue.parse(
        """{"type":"transfer-upload","groupId":"$id","status":"ready","files":[{"fileName":"photo.jpg"},{"fileName":"report.txt"}]}"""
    )!!.let { if (wrapped) JsonValue.obj("type" to JsonValue.Str("data-attachment"), "data" to it) else it })

    @Test fun legacyInstructionsBecomeCardsWithoutChangingWireOrDuplicatingInlineImages() {
        val message = ChatMessage(role = ChatMessage.Role.User, parts = listOf(ChatPart.Text(text = "Read these"),
            ChatPart.File(mediaType = "image/jpeg", filename = "photo.jpg", url = "data:image/jpeg;base64,eA=="),
            ChatPart.Text(text = instruction() + " Open and read the pulled image files before answering image questions.")))
        val before = message.forWire.parts
        val row = ChatRow.rows(listOf(message)).filterIsInstance<ChatRow.User>().single()
        assertEquals("Read these", row.text)
        assertEquals(listOf("report.txt"), row.uploads.single().names)
        assertEquals(listOf("photo.jpg"), row.imageNames)
        assertEquals(before, message.forWire.parts)
        assertTrue(message.forWire.text.contains("transfer-pull.sh"))
    }

    @Test fun bothMetadataFormsAndLegacyInstructionDeduplicateByGroup() {
        for (wrapped in listOf(false, true)) {
            val display = TransferUpload.display(listOf(structured(wrapped), ChatPart.Text(text = instruction())))
            assertEquals("", display.text)
            assertEquals(1, display.uploads.size)
            val row = ChatRow.rows(listOf(ChatMessage(role = ChatMessage.Role.User, parts = listOf(structured(wrapped)))))
            assertEquals(1, row.filterIsInstance<ChatRow.User>().size)
        }
    }

    @Test fun combinedHistoryTextAndMultipleGroupsKeepUserContent() {
        val display = TransferUpload.display(listOf(ChatPart.Text(text = "My prompt\n" + instruction()),
            ChatPart.Text(text = instruction().replace(id, "abcdef0123456789abcdef01"))))
        assertEquals("My prompt", display.text)
        assertEquals(2, display.uploads.size)
    }

    @Test fun quotedMalformedCountsIdsAndOrdinaryFilenamesAreNotErased() {
        for (text in listOf("Example: " + instruction(), "\"" + instruction() + "\"", "```\n" + instruction() + "\n```",
            instruction(count = 21), instruction().replace(id, "../../private"), "Please run transfer-pull.sh and explain attachments")) {
            val result = TransferUpload.display(listOf(ChatPart.Text(text = text)))
            assertEquals(text, result.text)
            assertTrue(result.uploads.isEmpty())
        }
    }

    @Test fun legacyFilenamesContainingCommasStillResolveToAnAttachmentCard() {
        val display = TransferUpload.display(listOf(ChatPart.Text(text = instruction("report, draft.txt", 1))))
        assertEquals("", display.text)
        assertEquals(listOf("report, draft.txt"), display.uploads.single().names)
    }

    @Test fun malformedMetadataDoesNotCreateFetchableGroups() {
        for (raw in listOf(
            """{"type":"transfer-upload","groupId":"../../auth","files":[{"fileName":"a.txt"}]}""",
            """{"type":"transfer-upload","groupId":"$id","status":"pending","files":[{"fileName":"a.txt"}]}""",
            """{"type":"transfer-upload","groupId":"$id","files":[]}""")) {
            assertTrue(TransferUpload.display(listOf(ChatPart.Other(JsonValue.parse(raw)!!))).uploads.isEmpty())
        }
    }

    /** A photo part as a client sends it (`file`) or as the backend and Desktop save it (`image`). */
    private fun photo(name: String?, data: String = "eA==", saved: Boolean = true): ChatPart {
        val key = if (saved) "fileName" else "filename"
        val named = name?.let { ""","$key":"$it"""" }.orEmpty()
        return ChatPart.from(JsonValue.parse(
            """{"type":"${if (saved) "image" else "file"}","mediaType":"image/jpeg","url":"data:image/jpeg;base64,$data"$named}""")!!)
    }
    private fun upload(vararg names: String) = ChatPart.Other(JsonValue.parse(
        """{"type":"transfer-upload","groupId":"$id","status":"ready","files":[${names.joinToString(",") { """{"fileName":"$it"}""" }}]}""")!!)
    private fun row(vararg parts: ChatPart) =
        ChatRow.rows(listOf(ChatMessage(role = ChatMessage.Role.User, parts = parts.toList()))).filterIsInstance<ChatRow.User>().single()

    @Test fun aSavedPhotoIsShownWithItsName() {
        val row = row(ChatPart.Text(text = "Look at this"), photo("harbour.jpg"))
        assertEquals("Look at this", row.text)
        assertEquals(listOf("data:image/jpeg;base64,eA=="), row.images)
        assertEquals(listOf("harbour.jpg"), row.imageNames)
    }

    @Test fun aMessageThatIsOnlyASavedPhotoHasARow() {
        val rows = ChatRow.rows(listOf(ChatMessage(role = ChatMessage.Role.User, parts = listOf(photo("harbour.jpg")))))
        assertEquals(listOf(1), rows.filterIsInstance<ChatRow.User>().map { it.images.size })
    }

    @Test fun aSavedPhotoIsShownBesideAnUploadedFile() {
        val row = row(photo("harbour.jpg"), upload("report.txt"))
        assertEquals(listOf("harbour.jpg"), row.imageNames)
        assertEquals(listOf("report.txt"), row.uploads.single().names)
    }

    @Test fun aPhotoSentBothInlineAndUploadedIsShownOnce() {
        for (saved in listOf(false, true)) for (sent in listOf(upload("photo.jpg", "report.txt"), ChatPart.Text(text = instruction()))) {
            val row = row(photo("photo.jpg", saved = saved), sent)
            assertEquals("saved=$saved", listOf("photo.jpg"), row.imageNames)
            assertEquals(listOf("report.txt"), row.uploads.single().names)
            assertEquals(listOf("photo.jpg"), row.uploads.single().inMessage)
        }
    }

    @Test fun aPhotoInALegacyLabelThatCannotBeSplitIsShownOnce() {
        for (name in listOf("photo.jpg", "Image")) {
            val row = row(photo(name), ChatPart.Text(text = instruction("photo.jpg, notes, draft.txt", 2)))
            assertEquals(name, listOf(name), row.imageNames)
            assertEquals(name, listOf("photo.jpg"), row.uploads.single().inMessage)
        }
    }

    @Test fun aPhotoSavedWithoutAFileNameIsNotShownBesideItsUpload() {
        for (name in listOf(null, "Image")) {
            val alone = row(photo(name), upload("photo.jpg"))
            assertEquals("$name", 1, alone.images.size)
            assertTrue("$name", alone.uploads.isEmpty())
            val beside = row(photo(name), upload("report.txt"))
            assertEquals("$name", 1, beside.images.size)
            assertEquals("$name", listOf("report.txt"), beside.uploads.single().names)
            val both = row(photo(name, "AA=="), photo("photo.jpg"), upload("photo.jpg", "report.txt"))
            assertEquals(listOf(name, "photo.jpg"), both.imageNames)
            assertEquals("The upload of its name is the named photo's", listOf("photo.jpg"), both.uploads.single().inMessage)
        }
    }

    @Test fun eachUploadHidesOnePhotoOfItsName() {
        val row = row(photo("image.png", "AA=="), photo("image.png", "AQ=="), upload("image.png"))
        assertEquals(listOf("data:image/jpeg;base64,AA==", "data:image/jpeg;base64,AQ=="), row.images)
        assertTrue(row.uploads.isEmpty())
    }

    @Test fun anUploadThatIsOnlyTheMessagesPhotoIsNotDrawn() {
        val row = row(photo("photo.jpg"), upload("photo.jpg"))
        assertEquals(listOf("photo.jpg"), row.imageNames)
        assertTrue(row.uploads.isEmpty())
    }

    @Test fun eachPhotoInTheMessageHidesOneUploadedFileOfItsName() {
        val row = row(photo("image.png", "AA=="), upload("image.png", "image.png"))
        assertEquals(1, row.images.size)
        assertEquals(listOf("image.png"), row.uploads.single().names)
    }

    @Test fun aSavedPhotoIsWrittenBackAsItWasSaved() {
        val saved = JsonValue.parse(
            """{"type":"image","mediaType":"image/jpeg","url":"data:image/jpeg;base64,eA==","fileName":"harbour.jpg","path":"/tmp/harbour.jpg"}""")!!
        assertEquals(saved, ChatPart.from(saved).json)
    }

    @Test fun aCommaInOneNameDoesNotHideAnUnrelatedPhoto() {
        for (part in listOf(upload("harbour.jpg, notes.txt"), ChatPart.Text(text = instruction("harbour.jpg, notes.txt", 1)))) {
            assertEquals(listOf("harbour.jpg"), row(photo("harbour.jpg"), part).imageNames)
        }
        assertEquals(listOf("portrait"), row(photo("portrait"), upload("harbour.jpg")).imageNames)
    }
}
