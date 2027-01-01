@main
struct ConversationsScreenTests {
    static func check(_ condition: Bool, _ message: String) {
        if !condition { fatalError(message) }
    }

    static func main() {
        func screen(_ noComputer: Bool, _ loaded: Bool, _ rows: Bool, narrowed: Bool = false) -> ConversationsScreen {
            .of(noComputer: noComputer, chatsLoaded: loaded, hasRows: rows, narrowed: narrowed)
        }
        check(screen(true, true, true) == .listWithCard, "A chat is hidden for want of a computer")
        check(screen(true, false, false) == .loading, "The prompt flashes while chats load")
        check(screen(true, true, false) == .prompt, "Nothing to list, and no prompt")
        check(screen(true, true, true, narrowed: true) == .list, "The card stays over a filter or a search")
        check(screen(false, true, true) == .list && screen(false, true, false) == .list, "A computer changes the list")
        check(screen(false, false, false) == .loading && screen(false, false, true) == .list, "No loading state")
        print("Conversations screen passed")
    }
}
