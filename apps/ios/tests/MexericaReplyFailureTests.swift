import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum MexericaReplyFailureTests {
    static func main() {
        // Both directions of the contract: the server offers it, or it never heard of it.
        let offered = { (json: String) in MexericaReplyFailure.isOffered(Data(json.utf8)) }
        check(offered(#"{"roleAvatars":true,"channelReplyFailures":true}"#), "asks when the server offers it")
        check(!offered(#"{"roleAvatars":true}"#), "an older server without the key is not asked")
        check(!offered(#"{"channelReplyFailures":false}"#), "false is not an offer")
        check(!offered(#"{"channelReplyFailures":"true"}"#), "only a real true is an offer")
        check(!offered(#"{"error":{"message":"Not found"}}"#) && !offered("not json") && !offered("[]"), "anything else is not an offer")
        check(MexericaReplyFailure.ask.name == "replyFailures" && MexericaReplyFailure.ask.value == "include", "asks with the exact value")

        for code in ["tools", "offline", "auth", "usage", "timeout", "opencode_config", "no_model", "unknown"] {
            check(MexericaReplyFailure.Reason(code: code).rawValue == code, "reads \(code)")
        }
        check(MexericaReplyFailure.Reason(code: "brand_new") == .unknown, "an unknown code reads as unknown")
        check(MexericaReplyFailure.Reason(code: nil) == .unknown, "no code reads as unknown")
        let words = Set(["tools", "offline", "auth", "usage", "timeout", "opencode_config", "no_model", "unknown"].map { MexericaReplyFailure.Reason(code: $0).text })
        check(words.count == 8 && !words.contains("A Bot could not reply."), "each reason has its own words, never the server's line")
        // The Bot's own chat gets the runtime's English line (MEP-511): that one is named, the rest is left alone.
        for line in ["Internal error: No model chosen: connect an AI or choose a model for this Bot before the first message.",
                     "**Internal Error** (code: -32603)\nInternal error: No model chosen: connect an AI or choose a model for this Bot before the first message."] {
            check(MexericaReplyFailure.noModelText(line) == MexericaReplyFailure.Reason.no_model.text, "the no-model line is named")
        }
        check(MexericaReplyFailure.noModelText("Synthetic failure") == nil && MexericaReplyFailure.noModelText(nil) == nil,
              "any other error stays as it came")
        print("Reply failure contract passed")
    }
}
