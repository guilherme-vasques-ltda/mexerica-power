import Testing
@testable import nuphos_ios

enum DistributionReviewTests {
    private static let english = "Review requests before sending. This only approves assigning the work."
    private static let portuguese = "Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho."

    @Test static func theLastRequestStaysVisibleInLiveAndReopenedApprovals() {
        for header in [english, portuguese] {
            let line = header + "\n\n1. Writer\n" + String(repeating: "draft ", count: 600) + "\n\n2. Editor\nAfter 1\nReview the last paragraph"
            var part = ChatPart.ToolPart(toolCallId: "nuphos-wait", toolName: "berga_delegate", isDynamic: true,
                                         state: .approvalRequested, input: .object(["command": .string(line), "title": .string(line)]),
                                         approval: .init(id: "openab:nuphos-wait"))
            #expect(part.distributionReview == line)
            part.input = nil
            part.title = line
            part.toolName = "vault_get"
            part.approval = .init(id: "nuphos-wait")
            #expect(part.distributionReview == line)
            part.toolName = line
            #expect(part.distributionReview == line)
            part.state = .outputAvailable
            #expect(part.distributionReview == nil)
        }
    }

    @Test static func unrelatedCallsAndMismatchedCommandsKeepTheirNormalDisplay() {
        let line = english + "\n\n1. Writer"
        var part = ChatPart.ToolPart(toolCallId: "nuphos-wait", toolName: "terminal", isDynamic: true,
                                     state: .approvalRequested, approval: .init(id: "nuphos-wait"), title: line)
        #expect(part.distributionReview == nil)
        part.toolName = "vault_get"
        part.title = "Read a secure input"
        #expect(part.distributionReview == nil)
        part.title = line
        part.input = .object(["command": .string("pwd")])
        #expect(part.distributionReview == nil)
        part.input = nil
        part.approval = .init(id: "nuphos-other")
        #expect(part.distributionReview == nil)
    }
}
