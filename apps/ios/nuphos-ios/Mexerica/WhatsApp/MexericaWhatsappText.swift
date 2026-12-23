import Foundation

/// Every text the WhatsApp screen shows, in one place so the final wording replaces it here (MEP-174).
/// Each is translated in `Shared/Localizable.xcstrings`.
enum MexericaWhatsappText {
    static let title = String(localized: "WhatsApp")
    static let unofficial = String(localized: "Unofficial connection")

    static let riskTitle = String(localized: "Before you link a number")
    static let riskBody = String(localized: "This connection uses WhatsApp Web without an official agreement with WhatsApp. WhatsApp may limit or ban the linked number. Use a number you can afford to lose, never your main one. The bot reads only what you allow, and you can disconnect at any time.")
    static let riskAccept = String(localized: "I understand the risks")
    static let riskNewer = String(localized: "Update the app to read the new notice before linking a number.")

    static func state(_ state: String) -> String {
        switch state {
        case "off": String(localized: "Not linked")
        case "pairing": String(localized: "Linking…")
        case "connected": String(localized: "Connected")
        case "reconnecting": String(localized: "Reconnecting…")
        case "needs-reconnect": String(localized: "Disconnected by WhatsApp. Link again.")
        default: String(localized: "Unavailable")
        }
    }

    static func pairedSince(_ date: String) -> String { String(localized: "Linked since \(date)") }

    static let linkTitle = String(localized: "Link a number")
    static let phoneLabel = String(localized: "Phone number with country code")
    static let phoneHint = String(localized: "Digits only, for example 5511912345678.")
    static let getCode = String(localized: "Get linking code")
    static let codeSteps = String(localized: "On the phone with this number, open WhatsApp > Linked devices > Link a device > Link with phone number instead, and type this code.")
    static let showQR = String(localized: "Show a QR code instead")
    static let qrSteps = String(localized: "On another phone, open WhatsApp > Linked devices > Link a device and scan this code.")
    static let waitingQR = String(localized: "Waiting for the QR code…")
    static let cancelLink = String(localized: "Cancel linking")

    static let settingsTitle = String(localized: "What the bot does")
    static let wakeLabel = String(localized: "Wakes up")
    static func wake(_ value: String) -> String {
        switch value {
        case "on-demand": String(localized: "Only when asked in the chat")
        case "each-message": String(localized: "On each new message")
        case "interval": String(localized: "Every few minutes")
        default: value
        }
    }
    static let intervalLabel = String(localized: "Every how many minutes")
    static func intervalRange(_ range: ClosedRange<Int>) -> String {
        String(localized: "Between \(range.lowerBound) and \(range.upperBound) minutes.")
    }
    static let powerLabel = String(localized: "Can")
    static func power(_ value: String) -> String {
        switch value {
        case "view": String(localized: "Only read")
        case "reply-direct": String(localized: "Reply to people")
        case "reply-groups": String(localized: "Reply to people and groups")
        default: value
        }
    }
    static let sendLabel = String(localized: "Before sending")
    static func send(_ value: String) -> String {
        switch value {
        case "ask": String(localized: "Ask me first")
        case "auto": String(localized: "Send on its own")
        default: value
        }
    }
    static let retentionLabel = String(localized: "Keep messages for")
    static let retentionUnset = String(localized: "Not chosen yet")
    static let retentionHint = String(localized: "After this time, messages are also deleted from the bot's computer.")
    static let retentionUnsetHint = String(localized: "Until you choose, messages stay on the bot's computer, but they leave the app after 90 days.")
    static func days(_ days: Int) -> String { String(localized: "\(days) days") }

    static let transcriptionTitle = String(localized: "Transcription")
    static let transcribeAudio = String(localized: "Transcribe audio")
    static let transcribeAudioHint = String(localized: "Includes voice notes. The bot gets the text along with the audio.")
    static let transcribeVideo = String(localized: "Transcribe videos")
    static let transcribeVideoHint = String(localized: "Only the video's sound becomes text.")
    static let transcribeFrom = String(localized: "Transcribe from")
    static func contacts(_ value: String) -> String {
        switch value {
        case "marked": String(localized: "Only marked contacts")
        case "all": String(localized: "All contacts")
        default: value
        }
    }
    static let transcriptionFailed = String(localized: "Could not load the transcription settings")
    static let transcriptionNotReady = String(localized: "Set up your transcription key in the voice settings")
    static let transcriptionPending = String(localized: "Applying to WhatsApp…")
    static let transcriptionPrivacy = String(localized: "Audio leaves your server for the transcription provider only from these conversations, and is deleted there within 7 days.")

    static func refusal(_ reason: String) -> String {
        switch reason {
        case "bot_gone": String(localized: "This bot no longer exists")
        case "runtime_unpinned": String(localized: "Choose where this bot runs")
        case "runtime_unavailable", "runtime_transport": String(localized: "The computer where this bot runs isn't available")
        case "runtime_device": String(localized: "For WhatsApp, this bot needs to run in the cloud, not on your computer")
        case "runtime_not_claude": String(localized: "For WhatsApp, this bot needs to run with Claude Code")
        case "runtime_signed_out": String(localized: "Sign in to your Claude account on the computer where this bot runs")
        case "runtime_outdated": String(localized: "Update the computer where this bot runs")
        default: String(localized: "Check where this bot runs")
        }
    }
    static let refusalTitle = String(localized: "The bot didn't answer on WhatsApp")

    static let contactsEmpty = String(localized: "No contacts yet. A contact shows up here after sending a message to this number.")
    static let contactsFailed = String(localized: "Could not load contacts")
    static let contactUnnamed = String(localized: "Unnamed contact")
    static let contactWakes = String(localized: "Wakes the bot")

    static let disconnect = String(localized: "Disconnect number")
    static let disconnectConfirm = String(localized: "Disconnect this number from the bot?")
    static let disconnectBody = String(localized: "The bot stops reading and answering on WhatsApp.")
    static let forget = String(localized: "Turn off here only")
    static let forgetHint = String(localized: "WhatsApp can't be reached now. You can turn the number off here and remove the device on your phone.")
    static let contentLeft = String(localized: "Some WhatsApp data is still on the bot's computer. To try deleting it again, connect WhatsApp and disconnect it once more.")
    static let removeOnPhone = String(localized: "Turned off. Also remove this device in WhatsApp > Linked devices on your phone.")

    static func failure(_ code: String?) -> String {
        switch code {
        case "risk_notice_outdated", "risk_notice_required": String(localized: "The notice changed. Read it again.")
        case "already_linked": String(localized: "Disconnect the current number first.")
        case "not_pairing", "pairing_expired": String(localized: "Linking took too long. Start again.")
        case "whatsapp_unavailable": String(localized: "WhatsApp isn't available on this server right now.")
        case "whatsapp_failed": String(localized: "WhatsApp didn't answer. Try again.")
        case "session_required": String(localized: "Sign in to the app again to manage WhatsApp.")
        case "phone": String(localized: "Enter the full number with country code, 8 to 15 digits.")
        default: String(localized: "Something went wrong. Try again.")
        }
    }
}
