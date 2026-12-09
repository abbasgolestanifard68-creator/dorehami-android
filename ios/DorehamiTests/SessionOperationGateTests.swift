import XCTest
@testable import Dorehami

private actor GateConcurrencyProbe {
    private(set) var active = 0
    private(set) var maximumActive = 0

    func enter() {
        active += 1
        maximumActive = max(maximumActive, active)
    }

    func leave() {
        active -= 1
    }
}

final class SessionOperationGateTests: XCTestCase {
    func testOnlyOneSessionMutationCanRunAtATime() async {
        let gate = SessionOperationGate()
        let probe = GateConcurrencyProbe()

        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<20 {
                group.addTask {
                    let acquired = await gate.acquire()
                    guard acquired else { return }
                    await probe.enter()
                    try? await Task.sleep(nanoseconds: 2_000_000)
                    await probe.leave()
                    await gate.release()
                }
            }
        }

        let maximumActive = await probe.maximumActive
        XCTAssertEqual(maximumActive, 1)
    }

    func testWaitingOperationsAreReleasedAfterCurrentOperationFinishes() async {
        let gate = SessionOperationGate()
        let initialAcquired = await gate.acquire()
        XCTAssertTrue(initialAcquired)

        let waiter = Task {
            let acquired = await gate.acquire()
            guard acquired else { return false }
            await gate.release()
            return true
        }

        var queued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == 1 {
                queued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(queued)

        await gate.release()
        let waiterResult = await waiter.value
        let remainingWaiters = await gate.pendingWaiterCount
        XCTAssertTrue(waiterResult)
        XCTAssertEqual(remainingWaiters, 0)
    }

    func testCancelledWaiterIsRemovedAndDoesNotAcquireAfterRelease() async {
        let gate = SessionOperationGate()
        let initialAcquired = await gate.acquire()
        XCTAssertTrue(initialAcquired)

        let waiter = Task {
            await gate.acquire()
        }

        var queued = false
        for _ in 0..<100_000 {
            if await gate.pendingWaiterCount == 1 {
                queued = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(queued)

        waiter.cancel()
        let acquired = await waiter.value
        XCTAssertFalse(acquired)
        let remaining = await gate.pendingWaiterCount
        XCTAssertEqual(remaining, 0)

        await gate.release()
        let nextAcquired = await gate.acquire()
        XCTAssertTrue(nextAcquired)
        await gate.release()
    }

    func testAlreadyCancelledCallerDoesNotAcquireGate() async {
        let gate = SessionOperationGate()
        let task = Task {
            await gate.acquire()
        }
        task.cancel()

        let acquired = await task.value
        XCTAssertFalse(acquired)
        let remaining = await gate.pendingWaiterCount
        XCTAssertEqual(remaining, 0)
    }
}
