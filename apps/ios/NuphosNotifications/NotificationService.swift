// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Intents
import UIKit
import UserNotifications

/// Uses only the identity the server supplies: a Bot's face, or a Task's runtime mark.
/// Legacy payloads stay ordinary notifications; the system keeps its app-icon presentation.
final class NotificationService: UNNotificationServiceExtension {
    override func didReceive(
        _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        // A post from a Bot on the widgets turns it unread with that post (#5803).
        if let sessionId = request.content.userInfo["sessionId"] as? String, !request.content.body.isEmpty {
            BotWidgetSnapshot.received(sessionId: sessionId, text: request.content.body)
        }
        if let body = NoticeClock.body(request.content.userInfo["mexericaClock"] as? String, original: request.content.body),
           let notice = request.content.mutableCopy() as? UNMutableNotificationContent {
            notice.body = body
            contentHandler(notice)
            return
        }
        contentHandler(Self.fromAgent(request.content) ?? request.content)
    }

    private static func fromAgent(_ content: UNNotificationContent) -> UNNotificationContent? {
        guard BotAvatars.enabled,
              let sessionId = content.userInfo["sessionId"] as? String, !sessionId.isEmpty,
              let identity = BotAvatars.notificationIdentity(content.userInfo),
              let png = BotAvatars.notificationPNG(avatar: identity.avatar, background: identity.background) else { return nil }
        let agent = INPerson(
            personHandle: INPersonHandle(value: sessionId, type: .unknown), nameComponents: nil,
            displayName: content.title, image: INImage(imageData: png), contactIdentifier: nil, customIdentifier: sessionId)
        let intent = INSendMessageIntent(
            recipients: nil, outgoingMessageType: .outgoingMessageText, content: content.body, speakableGroupName: nil,
            conversationIdentifier: sessionId, serviceName: nil, sender: agent, attachments: nil)
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        interaction.donate(completion: nil)
        return try? content.updating(from: intent)
    }
}
