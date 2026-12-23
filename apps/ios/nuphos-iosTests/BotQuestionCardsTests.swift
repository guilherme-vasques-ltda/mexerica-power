// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Testing
@testable import nuphos_ios

enum BotQuestionCardsTests {
    @Test static func run() {
        aSecretRequestDrawsTheSecureInputCard()
        aFormRequestDrawsItsFieldsAndSite()
        aPlanOrASecretIsNeverAnsweredInWords()
        everyOpenQuestionIsAnsweredOnItsCard()
        aQuestionNamingTheMembersOwnCredentialIsConnectable()
        onlyAServerThatExplainsAQuestionOffersIt()
    }

    /// Mexerica (MEP-1740): without `explain`, as from an older server, the card draws no button.
    private static func onlyAServerThatExplainsAQuestionOffersIt() {
        func explain(_ json: String) -> QuestionExplanation? {
            try! JSONDecoder().decode(AgentConversation.InputRequest.self, from: Data(json.utf8)).explain
        }
        #expect(explain(#"{"id":"r","category":"approval","question":"Go?"}"#) == nil)
        #expect(explain(#"{"id":"r","category":"approval","question":"Go?","explain":{"status":"available"}}"#)?.canAsk == true)
        let pending = explain(#"{"id":"r","category":"approval","question":"Go?","explain":{"status":"pending","text":"Like a shelf."}}"#)
        #expect(pending?.canAsk == false && pending?.isPending == true && pending?.text == "Like a shelf.")
        #expect(explain(#"{"id":"r","category":"approval","question":"Go?","explain":{"status":"used"}}"#)?.canAsk == false)
        #expect(explain(#"{"id":"r","category":"approval","question":"Go?","explain":{"status":"later"}}"#)?.canAsk == false)
    }

    /// The listing names the secret, so a Bot's chat asks for it as the task does.
    private static func aSecretRequestDrawsTheSecureInputCard() {
        func ask(_ json: String) -> BotQuestion {
            BotQuestion(sessionId: "s", title: "Agent", request: try! JSONDecoder().decode(
                AgentConversation.InputRequest.self, from: Data(json.utf8)))
        }
        let part = ask(#"{"id":"r","category":"credential","question":"The API needs a key.","secretName":"API_KEY"}"#).secretPart
        #expect(part?.secretRequest?.name == "API_KEY")
        #expect(part?.secretRequest?.reason == "The API needs a key.")
        // Its request is the one the card closes once the value is saved.
        #expect(part?.decisionRequestId == "r")
        // Mexerica: the Vault mark rides along, so the Inbox draws the Vault card; without it, the file card (MEP-529).
        #expect(ask(#"{"id":"r","category":"credential","question":"Key?","secretName":"API_KEY","secretDestination":"vault"}"#)
            .secretPart?.savesSecretToVault == true)
        #expect(part?.savesSecretToVault == false)
        #expect(ask(#"{"id":"r","category":"credential","question":"Sign in."}"#).secretPart == nil)
        #expect(ask(#"{"id":"r","category":"credential","question":"Key?","secretName":"not a name"}"#).secretPart == nil)
    }

    /// A web form's details are asked in one card, so the Inbox and a Bot's chat draw every field and the site.
    private static func aFormRequestDrawsItsFieldsAndSite() {
        let request = try! JSONDecoder().decode(AgentConversation.InputRequest.self, from: Data(#"""
            {"id":"r","category":"credential","question":"The lookup needs these.","secretName":"CLINIC_LOOKUP",
             "fields":[{"name":"NATIONAL_ID","label":"ID number"},{"name":"BIRTH_DATE","label":"Date of birth"}],
             "site":"www.clinic.example"}
            """#.utf8))
        let secret = BotQuestion(sessionId: "s", title: "Agent", request: request).secretPart?.secretRequest
        #expect(secret?.name == "CLINIC_LOOKUP")
        #expect(secret?.fields?.map(\.name) == ["NATIONAL_ID", "BIRTH_DATE"])
        #expect(secret?.fields?.map(\.label) == ["ID number", "Date of birth"])
        #expect(secret?.site == "www.clinic.example")
    }

    private static func aPlanOrASecretIsNeverAnsweredInWords() {
        func ask(_ category: String, planId: String? = nil) -> BotQuestion {
            BotQuestion(sessionId: "s", title: "Agent", request: .init(
                id: "r", category: category, question: "Go?", options: ["Approve", "Reject"], askedAt: nil, planId: planId))
        }
        #expect(ask("preference").typed)
        #expect(!ask("approval", planId: "p1").typed)
        // A credential question with options is a choice like any other; only its secret card takes no words (#4029).
        #expect(ask("credential").typed)
        var secret = ask("credential").request
        secret.secretName = "DEPLOY_TOKEN"
        #expect(!BotQuestion(sessionId: "s", title: "Agent", request: secret).typed)
        // Without options it asks for the value itself, which is never typed into the chat.
        let bare = AgentConversation.InputRequest(id: "r", category: "credential", question: "Key?", options: nil, askedAt: nil)
        #expect(!BotQuestion(sessionId: "s", title: "Agent", request: bare).typed)
        // An integration question naming nothing to select, e.g. a service with no connector, takes words.
        #expect(ask("integration").typed)
        let plan = try! JSONDecoder().decode(
            AgentConversation.InputRequest.self, from: Data(#"{"id":"r","question":"Approve?","planId":"p1"}"#.utf8))
        #expect(plan.planId == "p1")
    }

    /// No open question is left without a way to answer it on its card: options or words beside Snooze and Dismiss,
    /// a form, a secure card or a picker, never "answer it elsewhere".
    private static func everyOpenQuestionIsAnsweredOnItsCard() {
        func ask(_ json: String) -> BotQuestion {
            BotQuestion(sessionId: "s", title: "Agent", request: try! JSONDecoder().decode(
                AgentConversation.InputRequest.self, from: Data(json.utf8)))
        }
        // A sign-in status card: a credential with options and no secret is answered with them, or in words (#4029).
        let signedIn = ask(#"{"id":"q","category":"credential","question":"Sign in?","options":["Signed in","Not now"]}"#)
        #expect(signedIn.options == ["Signed in", "Not now"] && signedIn.typed)
        // An integration naming no provider keeps its options and its words.
        let play = ask(#"{"id":"q","category":"integration","question":"Play review?","options":["I check","Wait"]}"#)
        #expect(play.options == ["I check", "Wait"] && play.typed)
        // A question with a markdown body and no options is answered in words.
        let repo = ask(#"{"id":"q","category":"preference","question":"Which repo?","body":"**Done**: `x`\n1. repo"}"#)
        #expect(repo.options == [] && repo.typed && repo.ownBody != nil)
        let plan = ask(#"{"id":"q","category":"approval","question":"Ship?","options":["Approve","Reject"],"planId":"p"}"#)
        #expect(plan.options == ["Approve", "Reject"])
        for question in [signedIn, play, repo, plan,
                         ask(#"{"id":"q","category":"credential","question":"Key?","secretName":"API_KEY"}"#),
                         ask(#"{"id":"q","category":"integration","question":"GCP?","providers":["gcp"]}"#),
                         ask(#"{"id":"q","category":"preference","question":"?","questions":[{"question":"A?","options":["1","2"],"multiSelect":true}]}"#)] {
            #expect(!question.request.question.isEmpty)
            #expect(question.options != nil || question.form != nil || question.secretPart != nil || question.connectable,
                         "\(question.request.category ?? "") has no way to be answered on its card")
        }
    }

    private static func aQuestionNamingTheMembersOwnCredentialIsConnectable() {
        func ask(_ json: String) -> BotQuestion {
            BotQuestion(sessionId: "s", title: "Agent", request: try! JSONDecoder().decode(
                AgentConversation.InputRequest.self, from: Data(json.utf8)))
        }
        let own = ask(#"{"id":"q","category":"integration","question":"?","credentials":[{"provider":"personal","id":"github"}]}"#)
        #expect(own.personalCredentials == ["github"] && own.connectable)
        // The card names the product, as the Connectors page does; an id it does not list stays as is.
        #expect(own.personalCredentialNames == "GitHub")
        let google = ask(#"{"id":"q","category":"integration","question":"?","credentials":[{"provider":"personal","id":"gmail"},{"provider":"personal","id":"google-drive"},{"provider":"personal","id":"foo"}]}"#)
        #expect(google.personalCredentialNames == "Gmail and Google Drive and foo")
        #expect(ask(#"{"id":"q","category":"integration","question":"?","providers":["github"]}"#).connectable)
        // A mix of providers and credentials, or a team credential named, gets no card in the Inbox.
        #expect(!ask(#"{"id":"q","category":"integration","question":"?","providers":["github"],"credentials":[{"provider":"personal","id":"github"}]}"#).connectable)
        #expect(!ask(#"{"id":"q","category":"integration","question":"?","credentials":[{"provider":"github","id":"166"}]}"#).connectable)
        // Naming no provider, it is answered in words, never by a picker no selection can answer it from.
        let unnamed = ask(#"{"id":"q","category":"integration","question":"Play Console?"}"#)
        #expect(!unnamed.connectable && unnamed.typed)
        #expect(!ask(#"{"id":"q","category":"integration","question":"?","providers":[]}"#).connectable)
        #expect(!ask(#"{"id":"q","category":"integration","question":"?","providers":["github"]}"#).typed)
    }
}
