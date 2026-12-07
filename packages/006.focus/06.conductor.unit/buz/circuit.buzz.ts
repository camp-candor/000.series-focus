import type { AirlockViolationReceipt } from '../../04.airlock.unit/fce/airlock.interface.js'
import type {
    DivergenceCounter,
    MonotonicEpoch,
    SceneState,
} from '../fce/conductor.interface.js'

export const DEFAULT_MAX_RETRIES_PER_TURN = 3
export const DEFAULT_MAX_TURNS_PER_SCENE = 40

/**
 * Clamps maxRetriesPerTurn strictly into [1, 3] (Three-Cycle Divergence Rule).
 */
export const clampMaxRetriesPerTurn = (raw?: number): number => {
    const val = Math.trunc(raw ?? DEFAULT_MAX_RETRIES_PER_TURN)
    if (val < 1) return 1
    if (val > DEFAULT_MAX_RETRIES_PER_TURN) return DEFAULT_MAX_RETRIES_PER_TURN
    return val
}

/**
 * Verifies monotonic fencing epoch against the scene's current epoch.
 * Rejects stale or out-of-order turns with EPOCH_CONFLICT (HTTP 409 equivalent).
 */
export const verifyFencingEpoch = (
    currentEpoch: MonotonicEpoch,
    expectedEpoch?: MonotonicEpoch,
): { ok: true } | { ok: false; code: 'EPOCH_CONFLICT'; detail: string } => {
    if (expectedEpoch === undefined) {
        return { ok: true }
    }
    if (Math.trunc(expectedEpoch) !== currentEpoch) {
        return {
            ok: false,
            code: 'EPOCH_CONFLICT',
            detail: `Stale fencing epoch: expected=${expectedEpoch} current=${currentEpoch}`,
        }
    }
    return { ok: true }
}

/**
 * Verifies that the scene has not exhausted its hard maxTurnsPerScene ceiling.
 */
export const verifySceneTurnCeiling = (
    scene: SceneState,
): { ok: true } | { ok: false; code: 'MAX_TURNS_REACHED'; detail: string } => {
    if (scene.turnCount >= scene.maxTurnsPerScene) {
        return {
            ok: false,
            code: 'MAX_TURNS_REACHED',
            detail: `Scene ${scene.sceneId} reached maxTurnsPerScene=${scene.maxTurnsPerScene}`,
        }
    }
    return { ok: true }
}

/**
 * Initializes a fresh per-turn divergence tracker bounded by maxRetriesPerTurn (<= 3).
 */
export const createDivergenceCounter = (
    turnId: string,
    speakerId: string,
    maxRetriesPerTurn: number,
): DivergenceCounter => ({
    turnId,
    speakerId,
    consecutiveFailures: 0,
    maxRetriesPerTurn: clampMaxRetriesPerTurn(maxRetriesPerTurn),
    tripped: false,
    lastViolations: [],
})

/**
 * Records a somatic or epistemic lint failure for the active turn attempt.
 * Trips the circuit breaker when consecutiveFailures reaches maxRetriesPerTurn (<= 3).
 */
export const recordDivergenceFailure = (
    counter: DivergenceCounter,
    violations: AirlockViolationReceipt[],
): DivergenceCounter => {
    const nextFailures = counter.consecutiveFailures + 1
    const tripped = nextFailures >= counter.maxRetriesPerTurn
    return {
        ...counter,
        consecutiveFailures: nextFailures,
        tripped,
        lastViolations: [...violations],
    }
}
