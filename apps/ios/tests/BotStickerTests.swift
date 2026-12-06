import Foundation

// The bot's sticker on its reply (MEP-171): which parts the app draws, and which row they replace.
@main
struct BotStickerTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    static func main() {
        let good = JSONValue.object(["art": .string("berga"), "mood": .string("uau")])
        let sticker = BotSticker(name: "sticker", data: good)
        check(sticker?.assetName == "figurinha-berga-uau", "a known mood and art name an image")
        check(sticker?.emoji == "😮", "the mood's emoji is what an old app shows")
        check(BotSticker(name: "steering", data: good) == nil, "another data part is not a sticker")
        check(BotSticker(name: "sticker", data: .object(["art": .string("../x"), "mood": .string("uau")])) == nil, "an art name that is a path is refused")
        check(BotSticker(name: "sticker", data: .object(["art": .string("berga"), "mood": .string("raiva")])) == nil, "an unknown mood is refused")
        check(BotSticker(name: "sticker", data: .object(["mood": .string("uau")])) == nil, "no art, no sticker")
        check(sticker?.textBefore("Feito! 😮") == "Feito!", "the answer keeps its text without the emoji")
        check(sticker?.textBefore("😮") == "", "a sticker alone leaves no text")
        check(sticker?.textBefore("    let x = 1 😮") == "    let x = 1", "an indented code block keeps its indent")
        check(sticker?.textBefore("Feito! 🎉") == nil, "another emoji is the answer's own")
        check(BotSticker.rowIndex("text.m1.3", messageId: "m1") == 3, "a text row names its part")
        check(BotSticker.rowIndex("text.m1.3.1", messageId: "m1") == nil, "a split row is not the emoji row")
        check(BotSticker.rowIndex("text.m2.3", messageId: "m1") == nil, "another message's row is not this one's")
        print("BotStickerTests passed")
    }
}
