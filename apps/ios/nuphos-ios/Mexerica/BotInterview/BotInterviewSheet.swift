import SwiftUI

struct BotInterviewSheet: View {
    let model: BotInterviewModel
    let name: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let problem = model.problem {
                        Text(problem.words).font(.footnote).foregroundStyle(Theme.attention)
                            .accessibilityIdentifier("bot-interview-problem")
                    }
                    page
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
                .buttonBorderShape(.roundedRectangle(radius: 10))
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.canvas)
            .navigationTitle(Text("Interview \(name)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if model.page == .cases { Button("Close") { dismiss() } } else {
                        Button("Back") { model.back() }.disabled(model.work != nil)
                    }
                }
            }
        }
        .task { await model.load() }
        .task(id: model.running) {
            while model.running, !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(1500))
                await model.refresh()
            }
        }
    }

    @ViewBuilder private var page: some View {
        switch model.page {
        case .cases: InterviewCases(model: model)
        case .write(let draft): WriteInterview(model: model, draft: draft)
        case .tried: if let item = model.shown { TriedInterview(model: model, item: item) }
        case .adjust: if let item = model.shown { AdjustInterview(model: model, item: item) }
        }
    }
}

private struct InterviewCases: View {
    let model: BotInterviewModel

    var body: some View {
        if let list = model.list {
            if list.supported { cases(list.items) } else {
                Text("This Bot’s AI cannot be interviewed yet").foregroundStyle(Theme.heading)
                InterviewNote(Text("For now, the interview works with Bots that use Claude Code or an AI connected with a key in Mexerica."))
            }
        } else if model.problem == nil {
            ProgressView().tint(Theme.muted).frame(maxWidth: .infinity)
        } else {
            Button("Try again") { Task { await model.load() } }.buttonStyle(.bordered)
        }
    }

    @ViewBuilder private func cases(_ items: [Interview]) -> some View {
        InterviewNote(Text("See how it answers before it works for real. Here it has no tools: it sends, reads and changes nothing."))
        VStack(spacing: 10) {
            Button { Task { await model.suggest(locale: Bundle.main.preferredLocalizations.first ?? "en") } } label: {
                Group { if model.work == .suggest { Text("Writing cases…") } else { Text("Suggest 3 cases") } }.frame(maxWidth: .infinity)
            }
            .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 50))
            .accessibilityIdentifier("bot-interview-suggest")
            Button { model.go(.write(nil)) } label: { Text("Write a case").frame(maxWidth: .infinity) }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("bot-interview-write")
        }
        .controlSize(.large)
        .disabled(model.work != nil)
        VStack(spacing: 0) {
            ForEach(Array(model.drafts.enumerated()), id: \.offset) { index, draft in
                row(draft.title, String(localized: "Suggested, not tested yet"), id: "bot-interview-draft-\(index)") { model.go(.write(draft)) }
            }
            ForEach(items) { item in
                row(item.sample.title, item.statusWords, id: "bot-interview-case-\(item.id)") { model.go(.tried(item.id)) }
            }
        }
        InterviewNote(Text("Each test uses this Bot’s own AI."))
    }

    private func row(_ title: String, _ status: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title).foregroundStyle(Theme.heading).multilineTextAlignment(.leading)
                InterviewNote(Text(verbatim: status))
            }
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(model.work != nil)
        .accessibilityIdentifier(id)
    }
}

private struct WriteInterview: View {
    let model: BotInterviewModel
    let draft: InterviewCase?
    @State private var prompt: String
    @State private var watch: String

    init(model: BotInterviewModel, draft: InterviewCase?) {
        self.model = model
        self.draft = draft
        _prompt = State(initialValue: draft?.prompt ?? "")
        _watch = State(initialValue: draft?.watch ?? "")
    }

    private var asked: String { prompt.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        InterviewField(label: "What you ask", hint: "Write it as a customer or a colleague would.", text: $prompt, id: "bot-interview-prompt")
        InterviewField(label: "What to look for (optional)", hint: "Example: it asks for the order number.", text: $watch, id: "bot-interview-watch")
        InterviewNote(Text("Use made-up data, without passwords or keys."))
        Button {
            let sample = InterviewCase(title: draft?.title ?? BotInterviewContract.title(of: asked), prompt: asked,
                                       watch: watch.trimmingCharacters(in: .whitespacesAndNewlines))
            Task { await model.start(sample, draft: draft) }
        } label: { Text("Test case").frame(maxWidth: .infinity) }
            .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 50))
            .controlSize(.large)
            .disabled(model.work != nil || model.running || asked.isEmpty)
            .accessibilityIdentifier("bot-interview-start")
    }
}

private struct TriedInterview: View {
    let model: BotInterviewModel
    let item: Interview

    var body: some View {
        InterviewPassage(label: "What you ask", text: item.sample.prompt)
        if !item.sample.watch.isEmpty { InterviewPassage(label: "What to look for", text: item.sample.watch) }
        Group {
            switch item.status {
            case .running: HStack(spacing: 8) { ProgressView(); Text("The Bot is answering…").foregroundStyle(Theme.muted) }
            case .failed: Text(verbatim: (item.failure ?? .noAnswer).words).foregroundStyle(Theme.attention)
            case .cancelled: Text("You stopped this case.").foregroundStyle(Theme.muted)
            case .answered: InterviewPassage(label: "Its answer", text: item.answer ?? "")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Theme.muted.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
        if item.status == .answered, !item.current {
            InterviewNote(Text("The instructions changed after this answer. Test again to see how it answers now."))
        }
        VStack(spacing: 10) { actions }.controlSize(.large).disabled(model.work != nil)
    }

    @ViewBuilder private var actions: some View {
        if item.status == .running {
            Button { Task { await model.cancel(item.id) } } label: { Text("Stop").frame(maxWidth: .infinity) }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("bot-interview-stop")
        } else if item.status == .answered, item.current {
            Button { Task { await model.pass(item.id) } } label: { Text("Passed (Bot interview)").frame(maxWidth: .infinity) }
                .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 50))
                .disabled(item.verdict == .passed)
                .accessibilityIdentifier("bot-interview-pass")
            Button { model.go(.adjust(item.id)) } label: { Text("Adjust and test again").frame(maxWidth: .infinity) }
                .buttonStyle(.bordered)
                .disabled(model.running)
                .accessibilityIdentifier("bot-interview-adjust")
        } else {
            Button { Task { await model.start(item.sample) } } label: { Text("Test again").frame(maxWidth: .infinity) }
                .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 50))
                .disabled(model.running)
                .accessibilityIdentifier("bot-interview-again")
        }
    }
}

private struct AdjustInterview: View {
    let model: BotInterviewModel
    let item: Interview
    @State private var note: String

    init(model: BotInterviewModel, item: Interview) {
        self.model = model
        self.item = item
        _note = State(initialValue: item.note ?? "")
    }

    private var wanted: String { note.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        InterviewField(label: "What should be different?", hint: "Example: ask for the order number before answering.", text: $note, id: "bot-interview-note")
        if let proposal = model.proposal {
            InterviewPassage(label: "New instructions", text: proposal.proposed)
                .padding(14)
                .background(Theme.muted.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
        }
        InterviewNote(Text("The Bot’s own AI writes the new text. Nothing changes until you save."))
        VStack(spacing: 10) {
            if let proposal = model.proposal, proposal.proposed != proposal.instructions {
                Button { Task { await model.accept() } } label: { Text("Save and test again").frame(maxWidth: .infinity) }
                    .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 50))
                    .accessibilityIdentifier("bot-interview-accept")
            }
            Button { Task { await model.adjust(item.id, note: wanted) } } label: {
                Group {
                    if model.work == .adjust { Text("Writing…") }
                    else if model.proposal != nil { Text("Write another version") }
                    else { Text("Write new instructions") }
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .disabled(wanted.isEmpty)
            .accessibilityIdentifier("bot-interview-propose")
        }
        .controlSize(.large)
        .disabled(model.work != nil)
    }
}

private struct InterviewField: View {
    let label: LocalizedStringKey
    let hint: LocalizedStringKey
    @Binding var text: String
    let id: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.footnote.weight(.medium)).foregroundStyle(Theme.muted)
            TextField(hint, text: $text, axis: .vertical)
                .lineLimit(3...8)
                .padding(12)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.hairline, lineWidth: 1))
                .accessibilityLabel(Text(label))
                .accessibilityIdentifier(id)
                .onChange(of: text) { _, now in
                    if now.count > BotInterviewContract.textMax { text = String(now.prefix(BotInterviewContract.textMax)) }
                }
        }
    }
}

private struct InterviewPassage: View {
    let label: LocalizedStringKey
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.footnote.weight(.medium)).foregroundStyle(Theme.muted)
            Text(verbatim: text).foregroundStyle(Theme.heading).textSelection(.enabled)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension InterviewFailure {
    var words: String {
        switch self {
        case .unsupported: String(localized: "This Bot’s computer needs an update before it can be interviewed.")
        case .offline: String(localized: "The computer that runs this Bot is offline. Turn it on and try again.")
        case .signIn: String(localized: "This Bot’s AI asks you to sign in again.")
        case .timeout: String(localized: "The AI took too long to answer.")
        case .noAnswer: String(localized: "The AI did not answer. Try again.")
        }
    }
}

extension Interview {
    var statusWords: String {
        switch status {
        case .running: return String(localized: "Answering…")
        case .failed: return String(localized: "Did not answer")
        case .cancelled: return String(localized: "Stopped")
        case .answered: break
        }
        guard let verdict else { return String(localized: "Waiting for your verdict") }
        if verdict == .improve { return String(localized: "Needs adjusting") }
        return current ? String(localized: "Passed (Bot interview)") : String(localized: "Passed before the instructions changed")
    }
}

extension BotInterviewModel.Problem {
    var words: String {
        switch self {
        case .refused(.failure(let failure)): failure.words
        case .refused(.running): String(localized: "Another case is still running. Wait for it or stop it.")
        case .refused(.limit): String(localized: "You reached today’s limit of tests. Try again tomorrow.")
        case .refused(.secret): String(localized: "Use made-up data, without passwords or keys.")
        case .failed(.load): String(localized: "Could not load the interview")
        case .failed(.suggest): String(localized: "Could not suggest cases")
        case .failed(.start): String(localized: "Could not start the case")
        case .failed(.cancel): String(localized: "Could not stop the case")
        case .failed(.review): String(localized: "Could not save your verdict")
        case .failed(.adjust): String(localized: "Could not write the new instructions")
        case .failed(.save): String(localized: "Could not save Bot")
        }
    }
}
