import XCTest
@testable import Dorehami

final class ApiChatRepositoryContractTests: XCTestCase {
    func testSendPayloadIncludesBackendRequiredUUIDAndText() throws {
        let id = UUID(uuidString: "D7F3B9A1-7C2D-4E6F-8A0B-1C2D3E4F5A6B")!
        let payload = ApiChatRepository.sendPayload(text: "سلام", clientMessageId: id)

        XCTAssertEqual(payload["clientMessageId"] as? String, id.uuidString.lowercased())
        XCTAssertEqual(payload["text"] as? String, "سلام")
        XCTAssertEqual(UUID(uuidString: payload["clientMessageId"] as! String), id)
    }

    func testSendPayloadGeneratesFreshClientMessageIdByDefault() throws {
        let first = ApiChatRepository.sendPayload(text: "اول")
        let second = ApiChatRepository.sendPayload(text: "دوم")

        let firstID = try XCTUnwrap(first["clientMessageId"] as? String)
        let secondID = try XCTUnwrap(second["clientMessageId"] as? String)
        XCTAssertNotNil(UUID(uuidString: firstID))
        XCTAssertNotNil(UUID(uuidString: secondID))
        XCTAssertNotEqual(firstID, secondID)
    }
}
