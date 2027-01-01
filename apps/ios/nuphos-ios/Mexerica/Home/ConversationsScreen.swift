/// What Conversations shows. A team that shows no computer still lists the chats the person is in,
/// under a card that says to connect one; the full-page prompt is for a list with nothing in it.
enum ConversationsScreen: Equatable {
    case loading, prompt, listWithCard, list

    /// `noComputer`: the computers were read and there is none. `narrowed`: the unread filter or the
    /// search is on, which the card stays out of.
    static func of(noComputer: Bool, chatsLoaded: Bool, hasRows: Bool, narrowed: Bool) -> ConversationsScreen {
        if !noComputer { return chatsLoaded || hasRows ? .list : .loading }
        if hasRows { return narrowed ? .list : .listWithCard }
        return chatsLoaded ? .prompt : .loading
    }
}
