import SwiftUI

/// "Connect my storage" (MEP-1270): a page, opened from where new files go, that connects a bucket of the person's own,
/// shows the one connected, changes it or disconnects it. The server tests the bucket before it saves, and the secret
/// key never comes back to the app.
struct MexericaMyStorageView: View {
    enum Notice: Equatable {
        case connected, disconnected
        case failed(title: String, message: String?)
    }

    let api: BotStorageAPI
    var onChange: () -> Void = {}
    @State private var storage: MyStorage?
    @State private var loadFailed = false
    @State private var form: MyStorageForm?
    @State private var busy = false
    @State private var notice: Notice?
    @State private var confirming = false

    var body: some View {
        List {
            if let notice { Section { noticeRow(notice) } }
            if let storage {
                if let connection = storage.active, form == nil {
                    connected(connection, in: storage)
                } else {
                    formSections(storage)
                }
            } else if loadFailed {
                Section {
                    HStack {
                        Text("No connection. Try again.").foregroundStyle(Theme.body)
                        Spacer()
                        Button("Try again") { Task { await load() } }
                    }
                }
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .navigationTitle("Connect my storage")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .alert("Disconnect your storage?", isPresented: $confirming) {
            Button("Disconnect", role: .destructive) { disconnect() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("New files go back to Mexerica storage. The files already in your bucket stay there and keep opening in the app. Nothing in your bucket is deleted.")
        }
        .accessibilityIdentifier("mexerica-my-storage")
    }

    private func noticeRow(_ notice: Notice) -> some View {
        Group {
            switch notice {
            case .connected:
                Label { Text("Your storage is connected") } icon: { LucideIcon("circle-check", size: 16) }
                    .foregroundStyle(Theme.success)
            case .disconnected:
                Label { Text("Your storage was disconnected") } icon: { LucideIcon("circle-check", size: 16) }
                    .foregroundStyle(Theme.success)
            case .failed(let title, let message):
                Label {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).foregroundStyle(Theme.attention)
                        if let message { Text(message).font(Theme.Text.secondary).foregroundStyle(Theme.body) }
                    }
                } icon: {
                    LucideIcon("triangle-alert", size: 16).foregroundStyle(Theme.attention)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("mexerica-my-storage-notice")
    }

    @ViewBuilder private func connected(_ connection: MyStorageConnection, in storage: MyStorage) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                Text("Connected: “\(connection.bucket)” (\(storage.label(connection.service)))")
                    .font(Theme.Text.body).foregroundStyle(Theme.heading)
                Text("Key ending in \(connection.keyTail)").font(Theme.Text.secondary).foregroundStyle(Theme.muted)
                if connection.state == .reconnect {
                    Label { Text("Your bucket needs to be connected again.") } icon: { LucideIcon("triangle-alert", size: 14) }
                        .font(Theme.Text.secondary).foregroundStyle(Theme.attention)
                }
            }
            .padding(.vertical, 4)
            .accessibilityElement(children: .combine)
            Button("Change my storage") {
                notice = nil
                form = MyStorageForm(changing: connection) ?? storage.services.first.map { MyStorageForm(service: $0.service) }
            }
            .disabled(busy)
            .accessibilityIdentifier("mexerica-my-storage-change")
            Button("Disconnect", role: .destructive) { confirming = true }
                .disabled(busy)
                .accessibilityIdentifier("mexerica-my-storage-disconnect")
        }
    }

    @ViewBuilder private func formSections(_ storage: MyStorage) -> some View {
        Section {
            Text("Keep your Bots' new files in a bucket that is yours. Mexerica tests the bucket before saving, and your secret key never comes back to the app.")
                .font(Theme.Text.body).foregroundStyle(Theme.body)
        }
        if let current = form, let binding = Binding($form) {
            let label = storage.label(current.service.rawValue)
            Section {
                ForEach(storage.services) { option in serviceRow(option, selected: option.service == current.service) }
            } header: {
                Text("Choose the service").textCase(nil)
            } footer: {
                if let warning = current.service.warning { Text(warning) }
            }
            field("Bucket name", text: binding.bucket, help: current.service.bucketHelp, problem: current.problem(.bucket, label: label))
            if current.service.needsAddress {
                field("Address", text: binding.address, help: current.service.placeHelp, problem: current.problem(.address, label: label),
                      keyboard: .URL)
            } else {
                field("Region", text: binding.region, help: current.service.placeHelp, problem: nil)
            }
            Section {
                TextField("Access key ID", text: binding.accessKeyId)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .accessibilityIdentifier("mexerica-my-storage-key-id")
                SecureField("Secret access key", text: binding.secret)
                    .textContentType(.password)
                    .accessibilityIdentifier("mexerica-my-storage-secret")
                if let problem = current.problem(.secret, label: label) {
                    Text(problem).font(Theme.Text.secondary).foregroundStyle(Theme.attention)
                }
            } footer: {
                Text(current.service.keysHelp)
            }
            Section {
                Button(action: save) {
                    HStack(spacing: Theme.Space.small) {
                        if busy { ProgressView() }
                        Text(busy ? LocalizedStringKey("Testing your bucket…") : LocalizedStringKey("Test and save"))
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                }
                .disabled(!current.ready || busy)
                .accessibilityIdentifier("mexerica-my-storage-save")
                if current.changing, storage.active != nil {
                    Button("Cancel", role: .cancel) { form = nil }
                        .frame(maxWidth: .infinity)
                        .disabled(busy)
                }
            }
        }
    }

    private func serviceRow(_ option: StorageServiceOption, selected: Bool) -> some View {
        Button {
            guard form?.service != option.service else { return }
            form?.service = option.service
            form?.address = ""
            form?.region = ""
        } label: {
            HStack(spacing: Theme.Space.small) {
                Text(verbatim: option.label).foregroundStyle(Theme.heading)
                if option.testing {
                    Text("Being tested")
                        .font(Theme.Text.caption).foregroundStyle(Theme.body)
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(Theme.sunken, in: Capsule())
                }
                Spacer()
                if selected { LucideIcon("check", size: 16).foregroundStyle(Theme.heading) }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .disabled(busy)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("mexerica-my-storage-service-\(option.id)")
    }

    private func field(_ name: LocalizedStringKey, text: Binding<String>, help: String, problem: String?,
                       keyboard: UIKeyboardType = .asciiCapable) -> some View {
        Section {
            TextField(name, text: text)
                .keyboardType(keyboard)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
            if let problem { Text(problem).font(Theme.Text.secondary).foregroundStyle(Theme.attention) }
        } header: {
            Text(name).textCase(nil)
        } footer: {
            Text(help)
        }
    }

    private func load() async {
        do {
            let read = try await api.myStorage()
            storage = read
            loadFailed = false
            if read.active == nil, form == nil { form = read.services.first.map { MyStorageForm(service: $0.service) } }
        } catch {
            loadFailed = storage == nil
        }
    }

    private func save() {
        guard let form, form.ready, !busy else { return }
        busy = true
        notice = nil
        Task {
            do {
                _ = try await api.connect(form)
                self.form = nil
                await load()
                notice = .connected
                onChange()
            } catch {
                notice = .failed(title: String(localized: "Could not connect your storage"), message: BotStorageAPI.message(error))
            }
            busy = false
        }
    }

    private func disconnect() {
        guard !busy else { return }
        busy = true
        notice = nil
        Task {
            do {
                try await api.disconnect()
                form = nil
                await load()
                notice = .disconnected
                onChange()
            } catch {
                notice = .failed(title: String(localized: "Couldn't change it. Try again."), message: BotStorageAPI.message(error))
            }
            busy = false
        }
    }
}
