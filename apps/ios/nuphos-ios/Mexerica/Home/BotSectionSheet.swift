import SwiftUI

/// New Session, Rename Session and Delete Session, as small sheets over the home (MEP-413). A name is
/// checked before it is sent, as the server checks it: not empty, not another Session's, 40 at most.
struct BotSectionSheet: View {
    let sheet: MexericaHome.SectionSheet
    @Environment(MexericaHome.self) private var home
    @Environment(AgentStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var problem: BotSections.NameProblem?
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            switch sheet {
            case .create, .rename: nameForm
            case .delete(let section): deleteForm(section)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 28)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Theme.raised)
        .presentationDetents([.height(sheetHeight)])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.raised)
        .onAppear {
            if case .rename(let section) = sheet { name = section.name }
            focused = true
        }
    }

    @ScaledMetric(relativeTo: .body) private var baseHeight: CGFloat = 290

    private var sheetHeight: CGFloat {
        if case .delete = sheet { return baseHeight - 40 }
        return baseHeight
    }

    private var nameForm: some View {
        Group {
            if case .rename = sheet {
                Text("Rename Session").font(.title2.weight(.semibold)).foregroundStyle(Theme.heading)
            } else {
                Text("New Session").font(.title2.weight(.semibold)).foregroundStyle(Theme.heading)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text("Name").font(.subheadline).foregroundStyle(Theme.muted)
                TextField("E.g.: Store, Clients, Personal", text: $name)
                    .font(.body)
                    .focused($focused)
                    .submitLabel(.done)
                    .onSubmit(save)
                    .onChange(of: name) { _, value in
                        if value.count > BotSections.maxNameLength { name = String(value.prefix(BotSections.maxNameLength)) }
                        problem = nil
                    }
                    .padding(.horizontal, 14)
                    .frame(minHeight: 50)
                    .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(problem == nil ? Theme.outline : Theme.heading, lineWidth: problem == nil ? 0.5 : 1.5))
                    .accessibilityHint(problem.map(message) ?? Text(""))
                if let problem {
                    HStack(spacing: 8) {
                        MexericaIcon("alert", size: 18)
                        message(problem)
                    }
                    .font(.subheadline)
                    .foregroundStyle(Theme.heading)
                }
            }
            MexericaSheetButtons(cancel: "Cancel", confirm: createLabel, onCancel: { dismiss() }, onConfirm: save)
        }
    }

    private var createLabel: LocalizedStringKey {
        if case .rename = sheet { return "Save" }
        return "Create"
    }

    private func deleteForm(_ section: BotSection) -> some View {
        let count = BotSections.listed(section, among: Set(store.botsList.map(\.sessionId))).count
        return Group {
            Text("Delete the Session \(section.name)?").font(.title2.weight(.semibold)).foregroundStyle(Theme.heading)
            Group {
                if count == 0 {
                    Text("No Bot is deleted")
                } else if count == 1 {
                    Text("The Bot goes back to No session. No Bot is deleted")
                } else {
                    Text("The \(count) Bots go back to No session. No Bot is deleted")
                }
            }
            .font(.subheadline)
            .foregroundStyle(Theme.muted)
            Spacer(minLength: 0)
            MexericaSheetButtons(cancel: "Cancel", confirm: "Delete", onCancel: { dismiss() }) {
                home.delete(section)
                dismiss()
            }
        }
    }

    private func message(_ problem: BotSections.NameProblem) -> Text {
        switch problem {
        case .empty: Text("Give the Session a name")
        case .duplicate: Text("A Session with this name already exists")
        case .tooLong: Text("Use up to 40 characters")
        }
    }

    private func save() {
        var excluding: String?
        if case .rename(let section) = sheet { excluding = section.id }
        if let problem = BotSections.problem(with: name, among: home.sections, excluding: excluding) {
            self.problem = problem
            focused = true
            return
        }
        switch sheet {
        case .create(let sessionId): home.create(name: name, with: sessionId)
        case .rename(let section): home.rename(section, to: name)
        case .delete: break
        }
        dismiss()
    }
}
