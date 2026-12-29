import Observation

/// What is being typed in a chat, nil until the first edit. A class, not a `String` state: the
/// composer lives in its own hosting controller, which can redraw before the chat's state is
/// committed and would put an older text back over what was just typed.
@Observable final class MexericaComposerDraft {
    var text: String?
}
