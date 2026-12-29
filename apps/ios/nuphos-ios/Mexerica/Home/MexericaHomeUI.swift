import SwiftUI

/// The new home's own icons (MEP-413): a 1.5 pt line with round ends, drawn for Mexerica, tinted by
/// the text around them.
struct MexericaIcon: View {
    let name: String
    var size: CGFloat = 22

    init(_ name: String, size: CGFloat = 22) {
        self.name = name
        self.size = size
    }

    var body: some View {
        Image("mx-\(name)")
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// A Bots row's face, as the Bots list draws it: a chat's members, or the Bot's character on its disc.
struct MexericaBotFace: View {
    let row: AgentConversation
    var title: String
    var size: CGFloat = ListRowMetrics.avatar
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        let group = (row.faces?.count ?? 0) >= 2
        Group {
            if row.isChannel {
                ChatIcon(faces: row.faces ?? [], title: title, size: size, groupPhoto: row.groupPhoto)
            } else {
                AgentAvatar(agentId: row.sessionId, runtime: row.agentRuntime, size: size)
            }
        }
        .frame(width: size, height: size)
        .background {
            if !group {
                Circle().fill(Theme.raised)
                    .overlay(Circle().strokeBorder(Theme.outline, lineWidth: 1 / displayScale))
            }
        }
    }
}

/// The two buttons at the foot of the home's small sheets: the quiet one and the solid one.
struct MexericaSheetButtons: View {
    let cancel: LocalizedStringKey
    let confirm: LocalizedStringKey
    var confirmDisabled = false
    let onCancel: () -> Void
    let onConfirm: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onCancel) {
                Text(cancel).frame(maxWidth: .infinity, minHeight: 48)
                    .foregroundStyle(Theme.heading)
                    .background(Theme.raised, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
                    .overlay(RoundedRectangle(cornerRadius: Theme.Radius.button).strokeBorder(Theme.outline))
            }
            Button(action: onConfirm) {
                Text(confirm).frame(maxWidth: .infinity, minHeight: 48)
                    .foregroundStyle(confirmDisabled ? Theme.muted : Theme.textInverse)
                    .background(confirmDisabled ? Theme.sunken : Theme.actionPrimary, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
            }
            .disabled(confirmDisabled)
        }
        .font(.body.weight(.medium))
        .buttonStyle(.plain)
    }
}

/// A row of the home's action sheets: an icon, a label and, on the right, a note or a mark.
struct MexericaActionRow<Trailing: View>: View {
    let icon: String
    let title: Text
    var destructive = false
    let action: () -> Void
    @ViewBuilder var trailing: Trailing

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                MexericaIcon(icon, size: 19)
                title.font(.subheadline).multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                trailing.font(.footnote).foregroundStyle(Theme.muted)
            }
            .foregroundStyle(destructive ? Theme.danger : Theme.heading)
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

extension MexericaActionRow where Trailing == EmptyView {
    init(icon: String, title: Text, destructive: Bool = false, action: @escaping () -> Void) {
        self.init(icon: icon, title: title, destructive: destructive, action: action) { EmptyView() }
    }
}

/// A chip of a row of choices, solid when picked.
struct MexericaChip: View {
    let title: Text
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            title
                .font(.subheadline.weight(.medium))
                .padding(.horizontal, 14)
                .frame(minHeight: 36)
                .foregroundStyle(selected ? Theme.textInverse : Theme.heading)
                .background(selected ? Theme.actionPrimary : Theme.raised, in: Capsule())
                .overlay(Capsule().strokeBorder(selected ? Color.clear : Theme.outline))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// What a change said, with Undo when it can be undone; it leaves on its own.
struct MexericaToastView: View {
    @Environment(MexericaHome.self) private var home
    let toast: MexericaHome.Toast

    var body: some View {
        HStack(spacing: 12) {
            Text(toast.text)
                .font(.subheadline)
                .frame(maxWidth: .infinity, alignment: .leading)
            if toast.undo != nil {
                Button("Undo") { home.undo(toast) }
                    .font(.subheadline.weight(.semibold))
                    .buttonStyle(.plain)
            }
        }
        .foregroundStyle(Theme.canvas)
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .background(Theme.heading, in: RoundedRectangle(cornerRadius: 16))
        .padding(.horizontal, 20)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
        .task(id: toast.id) {
            try? await Task.sleep(for: .seconds(4))
            if home.toast?.id == toast.id { home.toast = nil }
        }
    }
}
