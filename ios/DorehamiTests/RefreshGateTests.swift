import XCTest
@testable import Dorehami

private actor GateTestStartBarrier {
    private var continuation: CheckedContinuation<Void, Never>?
    private var waiting = false
    private var opened = false

    var isWaiting: Bool { waiting }

    func pause() async {
        guard !opened else { return }
        waiting = true
        await withCheckedContinuation { continuation in
            self.continuation = continuation
        }
    }

    func open() {
        opened = true
        continuation?.resume()
        continuation = nil
    }
}

final class RefreshGateTests: XCTestCase {
    func testConcurrentCallersShareSuccessfulRefreshResult() async {
        let gate = RefreshGate()

        let leader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(leader)

        let follower = Task {
            await gate.joinOrLead(for: "refresh-token-A")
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
        let nextLeader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(nextLeader)
        await gate.finish(true)
    }

    func testConcurrentCallersShareFailedRefreshResultAndGateResets() async {
        let gate = RefreshGate()

        let leader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(leader)

        let follower = Task {
            await gate.joinOrLead(for: "refresh-token-A")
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

        let nextLeader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(nextLeader)
        await gate.finish(false)
    }


    func testMultipleConcurrentFollowersReceiveOneSharedResult() async {
        let gate = RefreshGate()

        let leader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(leader)

        let followers = (0..<5).map { _ in
            Task {
                await gate.joinOrLead(for: "refresh-token-A")
            }
        }

        var allFollowersQueued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == followers.count {
                allFollowersQueued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(
            allFollowersQueued,
            "All concurrent callers should join the same in-flight refresh."
        )

        await gate.finish(true)
        var results: [Bool?] = []
        for follower in followers {
            results.append(await follower.value)
        }
        XCTAssertEqual(results.count, 5)
        XCTAssertTrue(results.allSatisfy { $0 == true })

        // A new request after fan-out must become the next leader.
        let nextLeader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(nextLeader)
        await gate.finish(false)
    }

    func testCancelledFollowerIsRemovedAndDoesNotWaitForRefreshCompletion() async {
        let gate = RefreshGate()

        let leader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(leader)

        let follower = Task {
            await gate.joinOrLead(for: "refresh-token-A")
        }

        var followerQueued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == 1 {
                followerQueued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(followerQueued, "The follower should join the active refresh.")

        follower.cancel()
        let cancelledResult = await follower.value
        XCTAssertEqual(cancelledResult, false)
        let remainingWaiters = await gate.pendingWaiterCount
        XCTAssertEqual(remainingWaiters, 0)

        // Finishing the original refresh must not resume the cancelled caller twice.
        await gate.finish(true)
        let nextLeader = await gate.joinOrLead(for: "refresh-token-A")
        XCTAssertNil(nextLeader)
        await gate.finish(true)
    }


    func testDifferentRefreshTokenDoesNotSharePreviousSessionsResult() async {
        let gate = RefreshGate()

        let oldSessionLeader = await gate.joinOrLead(for: "old-session-refresh-token")
        XCTAssertNil(oldSessionLeader)

        let newSessionCaller = Task {
            await gate.joinOrLead(for: "new-session-refresh-token")
        }

        var newSessionQueued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == 1 {
                newSessionQueued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(newSessionQueued)

        // The old session's result must not be presented as the new session's result.
        await gate.finish(false)
        let newSessionResult = await newSessionCaller.value
        XCTAssertNil(newSessionResult)

        // The different-token caller becomes a leader and completes its own flight.
        let newSessionLeader = await gate.joinOrLead(for: "new-session-refresh-token")
        XCTAssertNil(newSessionLeader)
        await gate.finish(true)
    }

    func testAlreadyCancelledCallerDoesNotBecomeRefreshLeader() async {
        let gate = RefreshGate()
        let barrier = GateTestStartBarrier()
        let task = Task {
            await barrier.pause()
            return await gate.joinOrLead(for: "refresh-token-A")
        }

        var reachedBarrier = false
        for _ in 0..<100_000 {
            if await barrier.isWaiting {
                reachedBarrier = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(reachedBarrier)

        // Cancellation is guaranteed to happen before joinOrLead(for: "refresh-token-A") is entered.
        task.cancel()
        await barrier.open()

        let result = await task.value
        XCTAssertEqual(result, false)
        let remainingWaiters = await gate.pendingWaiterCount
        XCTAssertEqual(remainingWaiters, 0)
    }
}
