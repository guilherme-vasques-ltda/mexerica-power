package ai.nuphos.android.mexerica.home

/**
 * What Conversations shows. A team that shows no computer still lists the chats the person is in,
 * under a card that says to connect one; the full-page prompt is for a list with nothing in it.
 */
enum class ConversationsScreen {
    Loading, Prompt, ChatsWithCard, Chats;

    companion object {
        /**
         * [noComputer]: the computers were read and there is none. [narrowed]: the unread filter is on,
         * which the card stays out of.
         */
        fun of(noComputer: Boolean, chatsLoaded: Boolean, hasRows: Boolean, narrowed: Boolean): ConversationsScreen = when {
            !noComputer -> if (chatsLoaded || hasRows) Chats else Loading
            hasRows -> if (narrowed) Chats else ChatsWithCard
            chatsLoaded -> Prompt
            else -> Loading
        }
    }
}
