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
        let barrier = GateTestStartBarrier()
        let task = Task {
            await barrier.pause()
            return await gate.acquire()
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

        // Cancellation is guaranteed to happen before acquire() is entered.
        task.cancel()
        await barrier.open()

        let acquired = await task.value
        XCTAssertFalse(acquired)
        let remaining = await gate.pendingWaiterCount
        XCTAssertEqual(remaining, 0)
    }

    func testCancellationAfterHandoffReleasesGateForNextWaiter() async {
        let gate = SessionOperationGate()
        let initialAcquired = await gate.acquire()
        XCTAssertTrue(initialAcquired)

        let barrier = GateTestStartBarrier()
        let waiter = Task {
            let acquired = await gate.acquire()
            guard acquired else { return false }
            await barrier.pause()
            if Task.isCancelled {
                await gate.release()
                return false
            }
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

        // release() hands ownership to the waiter, which pauses before accepting it.
        await gate.release()
        var reachedBarrier = false
        for _ in 0..<100_000 {
            if await barrier.isWaiting {
                reachedBarrier = true
                break
            }
            await Task.yield()
        }
        XCTAssertTrue(reachedBarrier)

        waiter.cancel()
        await barrier.open()
        let waiterResult = await waiter.value
        XCTAssertFalse(waiterResult)

        let nextAcquired = await gate.acquire()
        XCTAssertTrue(nextAcquired)
        await gate.release()
    }
}
