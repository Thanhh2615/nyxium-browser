import XCTest
@testable import Nyxium

final class NyxiumCoreBridgeTests: XCTestCase {
  func testForbiddenIpDetectsObfuscatedIpv4AndIpv6Nat64() {
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("127.0.0.1"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("0x7f000001"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("2130706433"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("0177.0.0.1"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("10.0.0.8"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("169.254.169.254"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("[::1]"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("64:ff9b::127.0.0.1"))
    XCTAssertTrue(NyxiumCoreBridge.isForbiddenIP("[::ffff:10.0.0.1]"))

    XCTAssertFalse(NyxiumCoreBridge.isForbiddenIP("1.1.1.1"))
    XCTAssertFalse(NyxiumCoreBridge.isForbiddenIP("93.184.216.34"))
    XCTAssertFalse(NyxiumCoreBridge.isForbiddenIP("2606:4700:4700::1111"))
  }

  func testLocalhostDomainChecks() {
    XCTAssertTrue(NyxiumCoreBridge.isLocalhostDomain("localhost"))
    XCTAssertTrue(NyxiumCoreBridge.isLocalhostDomain("localhost."))
    XCTAssertTrue(NyxiumCoreBridge.isLocalhostDomain("sub.localhost"))
    XCTAssertTrue(NyxiumCoreBridge.isLocalhostDomain("localhost.localdomain"))
    XCTAssertFalse(NyxiumCoreBridge.isLocalhostDomain("example.com"))
  }

  func testValidateDestinationUrlExtractsPortAndEnforcesSsrf() {
    let denied = NyxiumCoreBridge.validateDestinationURL("http://169.254.169.254/latest/meta-data")
    XCTAssertFalse(denied.allowed)
    XCTAssertEqual(denied.reason, "ssrf_forbidden_host")
    XCTAssertEqual(denied.normalizedHost, "169.254.169.254")
    XCTAssertEqual(denied.port, 80)

    let deniedIpv6 = NyxiumCoreBridge.validateDestinationURL("http://[::ffff:127.0.0.1]:8080/admin")
    XCTAssertFalse(deniedIpv6.allowed)
    XCTAssertEqual(deniedIpv6.reason, "ssrf_forbidden_host")
    XCTAssertEqual(deniedIpv6.port, 8080)

    let allowedPublic = NyxiumCoreBridge.validateDestinationURL("https://example.com:8443/path")
    XCTAssertTrue(allowedPublic.allowed)
    XCTAssertEqual(allowedPublic.normalizedHost, "example.com")
    XCTAssertEqual(allowedPublic.port, 8443)

    let allowedPrivateForTest = NyxiumCoreBridge.validateDestinationURL(
      "http://127.0.0.1:9090/health",
      allowPrivate: true
    )
    XCTAssertTrue(allowedPrivateForTest.allowed)
    XCTAssertEqual(allowedPrivateForTest.normalizedHost, "127.0.0.1")
    XCTAssertEqual(allowedPrivateForTest.port, 9090)

    let fileDenied = NyxiumCoreBridge.validateDestinationURL("file:///etc/passwd")
    XCTAssertFalse(fileDenied.allowed)
    XCTAssertEqual(fileDenied.reason, "file_access_disabled")
  }

  func testFnv1a32NonZeroAndConstantTimeEquals() {
    let h1 = NyxiumCoreBridge.fnv1a32NonZero("profile-vn-01")
    let h2 = NyxiumCoreBridge.fnv1a32NonZero("profile-vn-01")
    let h3 = NyxiumCoreBridge.fnv1a32NonZero("profile-vn-02")
    XCTAssertNotEqual(h1, 0)
    XCTAssertEqual(h1, h2)
    XCTAssertNotEqual(h1, h3)
    XCTAssertNotEqual(NyxiumCoreBridge.fnv1a32NonZero(""), 0)

    XCTAssertTrue(NyxiumCoreBridge.constantTimeEquals("token-abc-123", "token-abc-123"))
    XCTAssertFalse(NyxiumCoreBridge.constantTimeEquals("token-abc-123", "token-abc-124"))
    XCTAssertFalse(NyxiumCoreBridge.constantTimeEquals("short", "longer"))
  }

  func testConfigLineRoundTrip() {
    let sample = "nyxium.url.custom:https://example.com:8443/path?x=1"
    let encoded = NyxiumCoreBridge.encodeConfigLine(sample)
    XCTAssertFalse(encoded.isEmpty)
    XCTAssertEqual(NyxiumCoreBridge.decodeConfigLine(encoded), sample)

    XCTAssertEqual(NyxiumCoreBridge.encodeConfigLine("a:1"), "613a31")
    XCTAssertEqual(NyxiumCoreBridge.decodeConfigLine("613a31"), "a:1")
    XCTAssertNil(NyxiumCoreBridge.decodeConfigLine("not-hex!"))
    XCTAssertNil(NyxiumCoreBridge.decodeConfigLine("abc"))
    XCTAssertEqual(NyxiumCoreBridge.encodeConfigLine("abc\0secret"), "")
    XCTAssertNil(NyxiumCoreBridge.decodeConfigLine("6162\0"))
  }
}
