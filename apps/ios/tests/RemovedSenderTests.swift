import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// A removed person's messages, owner and membership (MEP-1272): the app's label and no photo;
/// a sender without the flag keeps its name and photo, as with an older server.
@main
enum RemovedSenderTests {
    static func main() {
        let photo = JSONValue.string("https://lh3.googleusercontent.com/a/photo")
        let gone = ChatMessage.Sender(metadata: .object([
            "version": .number(1),
            "sender": .object(["type": .string("user"), "id": .string("u1"), "displayName": .string("Removed person"),
                               "removed": .bool(true), "avatarURL": photo]),
        ]))
        check(gone?.name == MexericaRemovedPerson.label, "a removed sender shows the app's label: \(gone?.name ?? "nil")")
        check(gone?.avatar == nil, "a removed sender has no photo")
        check(gone?.removed == true, "a removed sender is marked")

        let ada = ChatMessage.Sender(metadata: .object([
            "version": .number(1),
            "sender": .object(["type": .string("user"), "id": .string("u2"), "displayName": .string("Ada"), "avatarURL": photo]),
        ]))
        check(ada?.name == "Ada" && ada?.avatar != nil && ada?.removed == false, "a sender without the flag keeps its name and photo")

        let via = ChatMessage.Sender(metadata: .object([
            "version": .number(1), "source": .string("nuphos"),
            "sender": .object(["type": .string("agent"), "id": .string("bot"), "displayName": .string("Grok Bot"),
                               "onBehalfOf": .object(["id": .string("u1"), "displayName": .string("Removed person"), "removed": .bool(true)])]),
        ]))
        check(via?.name == "Grok Bot · via \(MexericaRemovedPerson.label)", "an agent token's message names the removed person by the label")
        check(via?.removed == false, "the Bot itself is not removed")

        let post = ChatMessage.Event.Post(.object([
            "id": .string("p1"), "text": .string("hi"), "more": .number(0),
            "sender": .object(["type": .string("user"), "id": .string("u1"), "displayName": .string("Removed person"),
                               "removed": .bool(true), "avatarURL": photo]),
        ]))
        check(post?.sender.name == MexericaRemovedPerson.label && post?.sender.avatar == nil && post?.sender.removed == true,
              "a wake notice's removed poster shows the label and no photo")

        var message = ChatMessage(id: "m1", role: .user, parts: [.text(.init(text: "Hello", state: .done))], createdAt: nil)
        message.metadata = .object([
            "version": .number(1),
            "sender": .object(["type": .string("user"), "id": .string("u1"), "displayName": .string("Removed person"), "removed": .bool(true)]),
        ])
        let channelPost = ChannelPost(message)
        check(channelPost?.removed == true && channelPost?.name == MexericaRemovedPerson.label && channelPost?.avatar == nil,
              "a chat post by a removed person shows the label and no photo")

        let user = NuphosUser(id: "u1", email: "", name: "Removed person", username: "", avatarURL: photo.stringValue ?? "", removed: true)
        check(user.displayName == MexericaRemovedPerson.label && user.avatar == nil, "a removed person object shows the label and no photo")

        let owner = try? JSONDecoder().decode(AgentConversation.Owner.self, from: Data(#"{"id":"u1","name":"Removed person","email":"","avatarURL":"","removed":true}"#.utf8))
        check(owner?.removed == true && owner?.displayName == MexericaRemovedPerson.label, "a removed owner shows the label")
        let oldOwner = try? JSONDecoder().decode(AgentConversation.Owner.self, from: Data(#"{"id":"u2","name":"Ada"}"#.utf8))
        check(oldOwner?.removed == nil && oldOwner?.displayName == "Ada", "an owner from an older server keeps its name")
        print("Removed sender passed")
    }
}
