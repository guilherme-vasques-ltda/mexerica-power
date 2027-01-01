import Observation

/// What is being typed in a chat, nil until the first edit, with the chat it belongs to. A class, not
/// a `String` state: the composer lives in its own hosting controller, which can redraw before the
/// chat's state is committed and would put an older text back over what was just typed.
@MainActor @Observable final class MexericaComposerDraft {
    private var edit: (scope: DraftPhotos.Scope, text: String)?

    func text(in scope: DraftPhotos.Scope) -> String {
        if let edit, edit.scope == scope { return edit.text }
        return ComposerDrafts.text(team: scope.team, session: scope.conversation, identity: scope.identity)
    }

    func set(_ text: String, in scope: DraftPhotos.Scope) {
        guard DraftPhotos.shared.isCurrent(scope) else { return }
        edit = (scope, text)
        ComposerDrafts.set(text, team: scope.team, session: scope.conversation, identity: scope.identity)
    }
}
