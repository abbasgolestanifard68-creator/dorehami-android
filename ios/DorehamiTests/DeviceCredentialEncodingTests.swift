import XCTest
@testable import Dorehami

final class DeviceCredentialEncodingTests: XCTestCase {
    func testBase64URLChallengeDecoding() {
        XCTAssertEqual(DeviceCredentialEncoding.decodeBase64URL("AQIDBA"), Data([1, 2, 3, 4]))
        XCTAssertNil(DeviceCredentialEncoding.decodeBase64URL("not valid!"))
    }

    func testP256PublicKeySPKIEncoding() {
        let point = Data([0x04] + Array(repeating: 0x11, count: 64))
        let spki = DeviceCredentialEncoding.subjectPublicKeyInfo(point)
        XCTAssertEqual(spki?.count, 91)
        XCTAssertEqual(Array(spki?.prefix(26) ?? Data()), [
            0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2A, 0x86, 0x48,
            0xCE, 0x3D, 0x02, 0x01, 0x06, 0x08, 0x2A, 0x86, 0x48,
            0xCE, 0x3D, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00
        ])
        XCTAssertEqual(spki?.suffix(65), point)
        XCTAssertNil(DeviceCredentialEncoding.subjectPublicKeyInfo(Data(repeating: 0, count: 64)))
    }
}
