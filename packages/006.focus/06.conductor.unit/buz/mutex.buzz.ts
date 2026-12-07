import type { ConductorModel } from '../conductor.model.js'
import type ConductorBit from '../fce/conductor.bit.js'
import type State from '../../99.core/state.js'
import type {
    CallStackTrace,
    MonotonicEpoch,
    TwoPhaseTx,
} from '../fce/conductor.interface.js'
import { verifyFencingEpoch } from './circuit.buzz.js'

/**
 * Pure Call-Stack Sentinel:
 * Inspects the trace stack for re-entrant actor loops. If targetActorId already appears
 * upstream in callStack, rejects immediately to make circular-wait deadlocks impossible.
 */
export const verifyCallStackPure = (
    callStack: CallStackTrace,
    targetActorId: string,
):
    | { ok: true; nextStack: CallStackTrace }
    | { ok: false; code: 'REENTRANT_CALL_LOOP'; detail: string } => {
    const stack = Array.isArray(callStack) ? callStack : []
    if (stack.includes(targetActorId)) {
        return {
            ok: false,
            code: 'REENTRANT_CALL_LOOP',
            detail: `Circular re-entry detected: ${targetActorId} already present in [${stack.join(' -> ')}]`,
        }
    }
    return {
        ok: true,
        nextStack: [...stack, targetActorId],
    }
}

/**
 * Canonical global alphanumeric sort order over participating actorIds.
 * Guarantees deadlock-free lock acquisition across concurrent multi-actor interactions.
 */
export const sortLockOrder = (actorIds: string[]): string[] =>
    Array.from(new Set(actorIds.map((id) => id.trim()).filter(Boolean))).sort(
        (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    )

export const verifyCallStack = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    const dat = bal?.dat || {}
    const targetActorId: string = dat.targetActorId || bal?.idx || ''
    const callStack: CallStackTrace = Array.isArray(dat.callStack)
        ? dat.callStack
        : []

    if (!targetActorId) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'verify-call-stack-err',
                    dat: { ok: false, code: 'INVALID_TARGET_ACTOR' },
                },
            })
        }
        return cpy
    }

    const res = verifyCallStackPure(callStack, targetActorId)
    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: res.ok ? 'verify-call-stack' : 'verify-call-stack-err',
                dat: res,
            },
        })
    }
    return cpy
}

export interface PrepareSharedIntentPayload {
    sceneId: string
    txId: string
    actorIds: string[]
    expectedEpoch: MonotonicEpoch
    intentKind: string
    payload?: Record<string, unknown>
    preconditionChecks?: Record<string, boolean>
    nowMs?: number
}

/**
 * Phase 1 of Two-Phase Commit (Prepare and Reserve):
 * Sorts actorIds alphanumerically, checks epoch fencing and preconditions, and atomically
 * reserves exclusive write leases on all participants--rolling back on any conflict.
 */
export const prepareSharedIntent = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    const dat = bal?.dat as PrepareSharedIntentPayload | undefined
    const scene = dat?.sceneId ? cpy.scenes[dat.sceneId] : undefined

    if (
        !dat ||
        !scene ||
        !dat.txId ||
        !Array.isArray(dat.actorIds) ||
        dat.actorIds.length === 0
    ) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'prepare-shared-intent-err',
                    dat: { ok: false, code: 'INVALID_PREPARE_PAYLOAD' },
                },
            })
        }
        return cpy
    }

    if (scene.lifecycle !== 'ACTIVE') {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'prepare-shared-intent-err',
                    dat: {
                        ok: false,
                        code: 'SCENE_NOT_ACTIVE',
                        detail: `lifecycle=${scene.lifecycle}`,
                    },
                },
            })
        }
        return cpy
    }

    const epochCheck = verifyFencingEpoch(scene.fencingEpoch, dat.expectedEpoch)
    if (!epochCheck.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'prepare-shared-intent-err',
                    dat: epochCheck,
                },
            })
        }
        return cpy
    }

    const sortedActorIds = sortLockOrder(dat.actorIds)
    const nowMs = dat.nowMs ?? Date.now()
    const acquired: string[] = []

    // Acquire write leases in strict alphanumeric order; roll back immediately on any failure
    for (const actorId of sortedActorIds) {
        if (!scene.participantIds.includes(actorId)) {
            for (const held of acquired) delete scene.activeLocks[held]
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'prepare-shared-intent-err',
                        dat: {
                            ok: false,
                            code: 'UNKNOWN_PARTICIPANT',
                            detail: actorId,
                        },
                    },
                })
            }
            return cpy
        }

        if (
            scene.activeLocks[actorId] &&
            scene.activeLocks[actorId] !== dat.txId
        ) {
            for (const held of acquired) delete scene.activeLocks[held]
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'prepare-shared-intent-err',
                        dat: {
                            ok: false,
                            code: 'LOCK_CONTENTION',
                            detail: `Actor ${actorId} locked by tx ${scene.activeLocks[actorId]}`,
                        },
                    },
                })
            }
            return cpy
        }

        if (
            dat.preconditionChecks &&
            dat.preconditionChecks[actorId] === false
        ) {
            for (const held of acquired) delete scene.activeLocks[held]
            const abortedTx: TwoPhaseTx = {
                txId: dat.txId,
                sceneId: scene.sceneId,
                sortedActorIds,
                expectedEpoch: dat.expectedEpoch,
                intentKind: dat.intentKind,
                payload: dat.payload || {},
                status: 'ABORTED',
                preparedAt: nowMs,
                settledAt: nowMs,
                abortReason: `PRECONDITION_FAILED:${actorId}`,
            }
            scene.transactions[dat.txId] = abortedTx
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'prepare-shared-intent-err',
                        dat: {
                            ok: false,
                            code: 'PRECONDITION_FAILED',
                            tx: abortedTx,
                        },
                    },
                })
            }
            return cpy
        }

        scene.activeLocks[actorId] = dat.txId
        acquired.push(actorId)
    }

    const tx: TwoPhaseTx = {
        txId: dat.txId,
        sceneId: scene.sceneId,
        sortedActorIds,
        expectedEpoch: dat.expectedEpoch,
        intentKind: dat.intentKind,
        payload: dat.payload || {},
        status: 'PREPARED',
        preparedAt: nowMs,
        settledAt: null,
    }
    scene.transactions[dat.txId] = tx

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'prepare-shared-intent',
                dat: { ok: true, tx },
            },
        })
    }
    return cpy
}

/**
 * Phase 2 of Two-Phase Commit (Commit):
 * Verifies tx is PREPARED and epoch matches, releases all locks, and increments fencingEpoch.
 */
export const commitSharedIntent = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    const dat = bal?.dat || {}
    const scene = dat.sceneId ? cpy.scenes[dat.sceneId] : undefined
    const tx = scene && dat.txId ? scene.transactions[dat.txId] : undefined

    if (!scene || !tx || tx.status !== 'PREPARED') {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'commit-shared-intent-err',
                    dat: { ok: false, code: 'TX_NOT_PREPARED' },
                },
            })
        }
        return cpy
    }

    const epochCheck = verifyFencingEpoch(scene.fencingEpoch, tx.expectedEpoch)
    if ('code' in epochCheck) {
        // Release stale locks and abort
        for (const actorId of tx.sortedActorIds) {
            if (scene.activeLocks[actorId] === tx.txId) {
                delete scene.activeLocks[actorId]
            }
        }
        tx.status = 'ABORTED'
        tx.settledAt = dat.nowMs ?? Date.now()
        tx.abortReason = epochCheck.detail
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'commit-shared-intent-err',
                    dat: { ...epochCheck, tx },
                },
            })
        }
        return cpy
    }

    for (const actorId of tx.sortedActorIds) {
        if (scene.activeLocks[actorId] === tx.txId) {
            delete scene.activeLocks[actorId]
        }
    }

    tx.status = 'COMMITTED'
    tx.settledAt = dat.nowMs ?? Date.now()
    scene.fencingEpoch += 1

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'commit-shared-intent',
                dat: { ok: true, tx, fencingEpoch: scene.fencingEpoch },
            },
        })
    }
    return cpy
}

/**
 * Deterministic Abort: releases all locks held by txId and marks transaction ABORTED.
 */
export const abortSharedIntent = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    const dat = bal?.dat || {}
    const scene = dat.sceneId ? cpy.scenes[dat.sceneId] : undefined
    const tx = scene && dat.txId ? scene.transactions[dat.txId] : undefined

    if (!scene || !tx) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'abort-shared-intent-err',
                    dat: { ok: false, code: 'TX_NOT_FOUND' },
                },
            })
        }
        return cpy
    }

    for (const actorId of tx.sortedActorIds) {
        if (scene.activeLocks[actorId] === tx.txId) {
            delete scene.activeLocks[actorId]
        }
    }

    tx.status = 'ABORTED'
    tx.settledAt = dat.nowMs ?? Date.now()
    tx.abortReason = dat.reason || 'EXPLICIT_ABORT'

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'abort-shared-intent',
                dat: { ok: true, tx },
            },
        })
    }
    return cpy
}
