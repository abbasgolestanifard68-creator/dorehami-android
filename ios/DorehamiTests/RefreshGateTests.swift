import XCTest
@testable import Dorehami

final class RefreshGateTests: XCTestCase {
    func testConcurrentCallersShareSuccessfulRefreshResult() async {
        let gate = RefreshGate()

        let leader = await gate.joinOrLead()
        XCTAssertNil(leader)

        let follower = Task {
            await gate.joinOrLead()
        }

        var followerQueued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == 1 {
                followerQueued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(followerQueued, "The second caller should wait for the active refresh.")

        await gate.finish(true)
        let sharedResult = await follower.value
        XCTAssertEqual(sharedResult, true)

        // A completed flight must release leadership for the next refresh cycle.
        let nextLeader = await gate.joinOrLead()
        XCTAssertNil(nextLeader)
        await gate.finish(true)
    }

    func testConcurrentCallersShareFailedRefreshResultAndGateResets() async {
        let gate = RefreshGate()

        let leader = await gate.joinOrLead()
        XCTAssertNil(leader)

        let follower = Task {
            await gate.joinOrLead()
        }

        var followerQueued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == 1 {
                followerQueued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(followerQueued, "The second caller should wait for the active refresh.")

        await gate.finish(false)
        let sharedResult = await follower.value
        XCTAssertEqual(sharedResult, false)

        let nextLeader = await gate.joinOrLead()
        XCTAssertNil(nextLeader)
        await gate.finish(false)
    }
}
