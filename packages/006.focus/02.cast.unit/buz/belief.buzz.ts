import type { CastModel } from '../cast.model.js'
import type CastBit from '../fce/cast.bit.js'
import type State from '../../99.core/state.js'
import {
    EpistemicHorizonEnum,
    type BeliefRecord,
    type BeliefSourceType,
} from '../fce/belief.interface.js'
import { BP_MAX, bankersRound, clampBp } from './cast.buzz.js'

/**
 * Applies hearsay confidence decay (0.8^h) in integer basis points using Banker's rounding.
 * Each hop multiplies the current basis-point value by 4/5 (8000/10000).
 */
export const computeHearsayDecayedConfidenceBp = (
    baseConfidenceBp: number,
    hopCount: number,
): number => {
    const hops = Math.max(0, Math.floor(hopCount))
    let current = clampBp(baseConfidenceBp)
    for (let i = 0; i < hops; i++) {
        current = clampBp(bankersRound((current * 8000) / BP_MAX))
    }
    return current
}

/**
 * Correlation-aware noisy-OR confidence merge in integer basis points:
 * - Independent source events combine via: 1 - (1 - p1)(1 - p2).
 * - Duplicate/correlated sourceEventId takes max(p1, p2) to prevent echo-chamber inflation.
 */
export const mergeNoisyOrConfidenceBp = (
    existingBp: number,
    incomingBp: number,
    isIndependentChannel: boolean,
): number => {
    const p1 = clampBp(existingBp)
    const p2 = clampBp(incomingBp)
    if (!isIndependentChannel) {
        return Math.max(p1, p2)
    }
    const complementProduct = ((BP_MAX - p1) * (BP_MAX - p2)) / BP_MAX
    return clampBp(BP_MAX - bankersRound(complementProduct))
}

export interface UpdateBeliefPayload {
    holderId: string
    topicId: string
    proposition: string
    horizon: EpistemicHorizonEnum
    confidenceBp: number
    sourceEventId: string
    sourceType: BeliefSourceType
    hopCount?: number
}

export const updateBeliefRecord = (
    cpy: CastModel,
    bal: CastBit,
    _ste?: State,
) => {
    const payload = bal?.dat as UpdateBeliefPayload | undefined
    if (
        !payload ||
        !payload.holderId ||
        !payload.topicId ||
        !payload.sourceEventId
    ) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'update-belief-record-err',
                    dat: { ok: false, error: 'INVALID_BELIEF_PAYLOAD' },
                },
            })
        }
        return cpy
    }

    if (!cpy.actors[payload.holderId]) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'update-belief-record-err',
                    dat: {
                        ok: false,
                        error: `UNKNOWN_HOLDER:${payload.holderId}`,
                    },
                },
            })
        }
        return cpy
    }

    if (!cpy.beliefs[payload.holderId]) {
        cpy.beliefs[payload.holderId] = {}
    }

    const hopCount = Math.max(0, Math.floor(payload.hopCount ?? 0))
    const effectiveIncomingBp =
        payload.sourceType === 'HEARSAY' || hopCount > 0
            ? computeHearsayDecayedConfidenceBp(payload.confidenceBp, hopCount)
            : clampBp(payload.confidenceBp)

    const existing = cpy.beliefs[payload.holderId][payload.topicId]
    let nextRecord: BeliefRecord

    if (existing) {
        const isIndependent = !existing.contributingEventIds.includes(
            payload.sourceEventId,
        )
        const mergedConfidenceBp = mergeNoisyOrConfidenceBp(
            existing.confidenceBp,
            effectiveIncomingBp,
            isIndependent,
        )
        const contributingEventIds = isIndependent
            ? [...existing.contributingEventIds, payload.sourceEventId].sort()
            : existing.contributingEventIds

        nextRecord = {
            holderId: payload.holderId,
            topicId: payload.topicId,
            proposition: payload.proposition || existing.proposition,
            horizon: payload.horizon,
            confidenceBp: mergedConfidenceBp,
            sourceEventId: payload.sourceEventId,
            contributingEventIds,
            sourceType: payload.sourceType,
            hopCount: Math.min(existing.hopCount, hopCount),
        }
    } else {
        nextRecord = {
            holderId: payload.holderId,
            topicId: payload.topicId,
            proposition: payload.proposition,
            horizon: payload.horizon,
            confidenceBp: effectiveIncomingBp,
            sourceEventId: payload.sourceEventId,
            contributingEventIds: [payload.sourceEventId],
            sourceType: payload.sourceType,
            hopCount,
        }
    }

    cpy.beliefs[payload.holderId][payload.topicId] = nextRecord

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'update-belief-record',
                dat: { ok: true, belief: nextRecord },
            },
        })
    }
    return cpy
}

export interface OverrideHorizonPayload {
    holderId: string
    topicId: string
    horizon: EpistemicHorizonEnum
    proposition?: string
    reasonEventId?: string
}

/**
 * Manual showrunner horizon re-anchoring (e.g. resetting back to TOTAL_IGNORANCE or WITHHELD).
 */
export const overrideHorizon = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    const payload = bal?.dat as OverrideHorizonPayload | undefined
    if (!payload || !payload.holderId || !payload.topicId || !payload.horizon) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'override-horizon-err',
                    dat: {
                        ok: false,
                        error: 'INVALID_HORIZON_OVERRIDE_PAYLOAD',
                    },
                },
            })
        }
        return cpy
    }

    if (!cpy.actors[payload.holderId]) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'override-horizon-err',
                    dat: {
                        ok: false,
                        error: `UNKNOWN_HOLDER:${payload.holderId}`,
                    },
                },
            })
        }
        return cpy
    }

    if (!cpy.beliefs[payload.holderId]) {
        cpy.beliefs[payload.holderId] = {}
    }

    const existing = cpy.beliefs[payload.holderId][payload.topicId]
    const eventId = payload.reasonEventId || 'showrunner_override'
    const isZeroedHorizon =
        payload.horizon === EpistemicHorizonEnum.TOTAL_IGNORANCE

    const nextRecord: BeliefRecord = {
        holderId: payload.holderId,
        topicId: payload.topicId,
        proposition: isZeroedHorizon
            ? ''
            : (payload.proposition ?? existing?.proposition ?? ''),
        horizon: payload.horizon,
        confidenceBp: isZeroedHorizon ? 0 : (existing?.confidenceBp ?? BP_MAX),
        sourceEventId: eventId,
        contributingEventIds: isZeroedHorizon ? [] : [eventId],
        sourceType: 'SHOWRUNNER_OVERRIDE',
        hopCount: 0,
    }

    cpy.beliefs[payload.holderId][payload.topicId] = nextRecord

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'override-horizon',
                dat: { ok: true, belief: nextRecord },
            },
        })
    }
    return cpy
}
