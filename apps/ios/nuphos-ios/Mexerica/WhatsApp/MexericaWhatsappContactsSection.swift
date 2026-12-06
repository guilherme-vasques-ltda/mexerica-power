import SwiftUI

/// The bot's contacts with the switch that lets each one wake it, as on Desktop and Android. Hidden on a
/// server without the contact routes; a contact shows up only after it writes to the number.
struct MexericaWhatsappContactsSection: View {
    let contacts: MexericaWhatsappContacts
    private typealias T = MexericaWhatsappText

    var body: some View {
        if let list = contacts.list {
            Section {
                if list.isEmpty && !contacts.failed {
                    Text(T.contactsEmpty).font(.subheadline).foregroundStyle(Theme.muted)
                }
                ForEach(list) { row($0) }
                if contacts.next != nil {
                    Button(String(localized: "Load more")) { Task { await contacts.more() } }
                        .disabled(contacts.loading)
                        .accessibilityIdentifier("whatsapp-contacts-more")
                }
                if contacts.failed { Text(T.contactsFailed).foregroundStyle(Theme.attention) }
            } header: { Text(String(localized: "Contacts")) }
            .listRowBackground(Theme.surface)
        }
    }

    private func row(_ contact: MexericaWhatsapp.Contact) -> some View {
        let name = contact.name ?? contact.maskedNumber ?? T.contactUnnamed
        return Toggle(isOn: Binding(get: { contact.marked }, set: { on in Task { await contacts.mark(contact.id, on) } })) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).lineLimit(1)
                if contact.name != nil, let masked = contact.maskedNumber {
                    Text(masked).font(Theme.Text.caption).foregroundStyle(Theme.muted).monospacedDigit()
                }
                Text(T.contactWakes).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
        }
        .disabled(contacts.marking.contains(contact.id))
        .accessibilityIdentifier("whatsapp-contact-\(contact.id)")
    }
}
