// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

struct AccountDeletionView: View {
    @Environment(AuthSession.self) private var session
    let user: NuphosUser
    @State private var request: DeletionStatus?
    @State private var erasesAll = false
    @State private var appleEndsByHand = false
    @State private var confirmation = ""
    @State private var code = ""
    @State private var password = ""
    @State private var usePassword = false
    @State private var busy = false
    @State private var loaded = false
    @State private var sent = false
    @State private var error: String?

    struct DeletionStatus: Decodable { let status: String; let requestedAt: String; let dueAt: String }
    struct Envelope: Decodable {
        let request: DeletionStatus?
        /// Only a server that erases all of the account says so; the promise on this screen follows it.
        var fullErasure: Bool?
        var appleEndsByHand: Bool?
    }

    var body: some View {
        Form {
            Section {
                Text("Request permanent account deletion").font(.headline)
                if erasesAll {
                    Text("Within 30 days of your request, your account is disabled and we start deleting your data for good. If another service does not confirm that your connection ended, we keep trying before we finish.", comment: "Legal text")
                    Text("As soon as you ask, your connections to other services, the service keys you saved and your photo are removed.", comment: "Legal text")
                    Text("If you own a team that has other people in it, first remove them in Members, or delete the team in Settings → General on a computer.", comment: "Legal text")
                } else {
                    Text("Within 30 days of your request, your account is disabled and anonymized: we permanently remove your email address, name, photo, phone number and sign-in methods (password, Apple, Google and company sign-in), and we automatically delete your sign-ins and sessions, password vault, personal memories and instructions, devices registered for notifications, unfinished connections to other services, the data Mexerica keeps about you, and the AI run records linked to you. Your personal GitHub and Linear connections and your photo are removed right away. Messages you left in teams that continue stay with the team and show as “Removed person”, with no name, email or photo. Teams you own where nobody else is a member are deleted too, and part of their data is erased 30 days later. If you own a team that has other people in it, first remove them in Members, or delete the team in Settings → General on a computer. The rest of your conversations and some integration records stay stored, already without your name, email or photo: deleting them automatically is not ready yet. Contact support to ask for them to be deleted.", comment: "Legal text")
                }
                Text("Notes and decisions you wrote in projects are deleted with your account, including the ones your team uses. To keep one for the team, ask a teammate to write it again before you delete your account.", comment: "Legal text")
                Text("This submits a deletion request; it does not instantly erase your account. You can continue using your account while the request is processed. Signing in again does not cancel the request.", comment: "Legal text")
                Link("Privacy policy", destination: URL(string: "https://www.mexerica.app/privacy")!)
            }
            if erasesAll { whatGoesAndStays }
            if let request {
                Section("Request received") {
                    LabeledContent("Status", value: request.status == "in_progress" ? String(localized: "In progress") : String(localized: "Requested"))
                    LabeledContent("Account disabled from", value: String(request.dueAt.prefix(10)))
                    Text("Your request has been saved. You do not need to contact support to start deletion.", comment: "Legal text")
                }
            } else {
                Section("Confirm it is you") {
                    if usePassword {
                        SecureField("Account password", text: $password).textContentType(.password)
                    } else {
                        Text("Send a verification code to \(user.email).")
                        Button(sent ? "Code sent — check your inbox" : "Send verification code") { Task { await sendCode() } }.disabled(busy || sent || !loaded)
                        TextField("Verification code", text: $code).textContentType(.oneTimeCode)
                            #if os(iOS)
                            .keyboardType(.numberPad)
                            #endif
                    }
                    Button(usePassword ? "Confirm with an email code" : "Confirm with my password") {
                        usePassword.toggle(); password = ""; code = ""; error = nil
                    }.disabled(busy)
                    TextField("Type DELETE", text: $confirmation).autocorrectionDisabled()
                    Button("Request permanent deletion", role: .destructive) { Task { await submit() } }
                        .disabled(busy || !loaded || confirmation != "DELETE" || (usePassword ? password.count < 12 : code.count != 6))
                }
            }
            if let error { Section { Text(error).foregroundStyle(.red); Button("Retry") { Task { await load() } } } }
            if busy { ProgressView() }
        }
        .navigationTitle("Delete account")
        .task { await load() }
    }

    @ViewBuilder
    private var whatGoesAndStays: some View {
        Section {
            Text("Your email address, name, photo, phone number, sign-in methods, password vault, personal memories, instructions and Skills.", comment: "Legal text")
            Text("Conversations only you could open, with their files, reminders and automations.", comment: "Legal text")
            Text("The text you wrote in conversations other people still use. A notice that the message was removed appears in its place.", comment: "Legal text")
            Text("The registration of your own computers in Mexerica, which are disconnected.", comment: "Legal text")
            Text("Teams you own where nobody else is a member. Part of their data is erased 30 days later.", comment: "Legal text")
        } header: { Text("What is deleted", comment: "Legal text") }
        Section {
            Text("What you did on someone else’s computer stays in its history for up to 90 days, shown as “Removed person”. A command you ran there is kept as it was written.", comment: "Legal text")
            Text("Files on your own computers. A team’s Mexerica computer you created passes to the team’s owner, with the files on it.", comment: "Legal text")
            Text("Files, documents and Skills you saved for a team stay with the team.", comment: "Legal text")
            Text("Records your teams need, such as AI usage, database requests and plans, stay without your name. A plan’s text, or a message from someone else, may still mention you.", comment: "Legal text")
            Text("Mexerica’s backups may keep your data for up to 30 days after it is deleted. If you used Mexerica Plugins, the company that provides those connections may keep records of that use for up to one year.", comment: "Legal text")
        } header: { Text("What can stay", comment: "Legal text") }
        if appleEndsByHand {
            Section {
                Text("Deleting your account does not do this for you. On your iPhone or iPad, open Settings, tap your name, then Sign in with Apple, choose Mexerica and delete it. Do it once you no longer need to sign in here.", comment: "Legal text")
                Link(destination: URL(string: "https://support.apple.com/102571")!) { Text("See Apple’s steps", comment: "Legal text") }
            } header: { Text("End Mexerica’s access in your Apple Account", comment: "Legal text") }
        }
    }

    private func load() async {
        guard let token = session.token else { return }
        do {
            let result: Envelope = try await AccountAPI.request("account-deletion", token: token)
            request = result.request; loaded = true; error = nil
            erasesAll = result.fullErasure == true
            appleEndsByHand = result.appleEndsByHand == true
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }

    private func sendCode() async {
        busy = true; error = nil
        defer { busy = false }
        do {
            let _: AccountAPI.OK = try await AccountAPI.request("email/request-code", method: "POST", body: ["email": user.email])
            sent = true
        } catch { self.error = error.localizedDescription }
    }

    private func submit() async {
        guard let token = session.token else { return }
        busy = true; error = nil
        defer { busy = false }
        do {
            let result: Envelope = try await AccountAPI.request("account-deletion", method: "POST", token: token, body: ["confirmation": confirmation, usePassword ? "password" : "code": usePassword ? password : code])
            request = result.request
            ComposerDrafts.forgetAll()
        } catch { self.error = error.localizedDescription; sent = false }
    }
}
