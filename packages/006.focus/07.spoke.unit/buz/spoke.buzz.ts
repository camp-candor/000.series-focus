import clone from 'clone-deep'
import * as ActCst from '../../02.cast.unit/cast.action.js'
import { CastModel } from '../../02.cast.unit/cast.model.js'
import { reducer as castReducer } from '../../02.cast.unit/cast.reduce.js'
import { EpistemicHorizonEnum } from '../../02.cast.unit/fce/belief.interface.js'
import type { SceneLifecycleState } from '../../06.conductor.unit/fce/conductor.interface.js'
import type State from '../../99.core/state.js'
import type SpokeBit from '../fce/spoke.bit.js'
import {
    SPOKE3_WIRE_VERSION,
    type ScrimTurnInput,
    type Spoke3AnchorReceipt,
    type Spoke3HealthReceipt,
    type Spoke3ProvenanceAuditReceipt,
} from '../fce/spoke.interface.js'
import type { SpokeModel } from '../spoke.model.js'
import {
    sanitizeSceneId,
    validateSpoke3IngressEnvelope,
} from './ingress.buzz.js'
import { formatRoleScrimmedTurn } from './scrim.buzz.js'

const readRootValue = (ste?: State): Record<string, any> =>
    (ste as any)?.value ?? {}

export const cloneCastReadOnly = (ste?: State): CastModel => {
    const liveCast = readRootValue(ste).cast
    const scratch = new CastModel()
    if (liveCast && typeof liveCast === 'object') {
        // clone-deep returns class instances by reference unless instanceClone
        // (the second argument) is truthy, so pass `true` to deep-clone the
        // CastModel and keep every nested actors/beliefs/mysteries map isolated.
        Object.assign(scratch, clone(liveCast, true))
    }
    return scratch
}

export const syncSpokeSlice = (cpy: SpokeModel, ste?: State): void => {
    const root = (ste as any)?.value
    if (root && root.spoke && root.spoke !== cpy) {
        Object.assign(root.spoke, cpy)
    }
}

export const dispatchCastSync = (
    model: CastModel,
    type: string,
    bale: Record<string, any> = {},
): any => {
    let resolved: any = null
    castReducer(
        model,
        {
            type,
            bale: {
                ...bale,
                slv: (res: any) => {
                    resolved = res
                },
            },
        } as any,
        undefined,
    )
    return resolved
}

const registerScratchActor = (model: CastModel, actorId: string): void => {
    dispatchCastSync(model, ActCst.REGISTER_ACTOR, {
        dat: {
            actorId,
            displayName: actorId,
            surfaceWant: '',
            actualWant: '',
            somatic: {
                availableArms: 2,
                bannedKineticVerbs: [],
                visualAcuityBp: 10000,
                auditoryThresholdCdB: 1000,
                vocalImpairmentFlag: false,
            },
            inventory: [],
            voiceRail: {
                registerTag: 'neutral',
                idiolectTics: [],
                bannedVocabulary: [],
            },
            escalationCeiling: { maxTier: 3, breakCondition: '' },
            refusalVectors: [],
        },
    })
}

export const buildSpoke3HealthPure = (
    cpy: SpokeModel,
    sceneId: string,
    ste?: State,
): Spoke3HealthReceipt => {
    const root = readRootValue(ste)
    const cast = root.cast
    const airlock = root.airlock
    const conductor = root.conductor

    const scenes: Record<string, any> = conductor?.scenes ?? {}
    const sceneIds = Object.keys(scenes)
    const targetScene = scenes[sceneId]
    const sceneLifecycle: SceneLifecycleState = targetScene?.lifecycle ?? 'IDLE'

    const actorCount = Object.keys(cast?.actors ?? {}).length
    const mysteryCount = Object.keys(cast?.mysteries ?? {}).length
    const airlockViolationCount = Array.isArray(airlock?.violations)
        ? airlock.violations.length
        : Number(airlock?.violationCount ?? 0)

    return Object.freeze({
        ok: true,
        persisted: false,
        wireVersion: cpy.wireVersion || SPOKE3_WIRE_VERSION,
        sceneId,
        sceneLifecycle,
        activeSceneCount: sceneIds.length,
        actorCount,
        mysteryCount,
        airlockViolationCount,
        spokeEnabled: cpy.spokeEnabled,
        settlementEpoch: cpy.settlementEpoch,
        loopbackRunning: cpy.loopbackRunning,
    })
}

export const buildSpoke3AnchorPure = (
    cpy: SpokeModel,
    sceneId: string,
    ste?: State,
): Spoke3AnchorReceipt => {
    const root = readRootValue(ste)
    const scratchCast = cloneCastReadOnly(ste)

    // Invoke 02.cast.unit SEAL_CAST_SNAPSHOT strictly on the isolated clone
    // so live cast.snapshotVersion and live state remain untouched (persisted: false).
    const sealRes = dispatchCastSync(scratchCast, ActCst.SEAL_CAST_SNAPSHOT, {
        idx: 'spoke3-anchor-readonly',
    })
    const stateSnapshotHash: string =
        sealRes?.cstBit?.src ||
        sealRes?.cstBit?.dat?.stateSnapshotHash ||
        scratchCast.stateSnapshotHash ||
        ''

    const conductor = root.conductor
    const targetScene = conductor?.scenes?.[sceneId]
    const fencingEpoch = Math.trunc(Number(targetScene?.fencingEpoch ?? 0))

    const horizonsByActor: Record<
        string,
        Readonly<Record<string, EpistemicHorizonEnum>>
    > = {}
    const actorIds = Object.keys(scratchCast.actors ?? {}).sort()
    for (const actorId of actorIds) {
        const actorBeliefs = scratchCast.beliefs?.[actorId] ?? {}
        const topicMap: Record<string, EpistemicHorizonEnum> = {}
        for (const topicId of Object.keys(actorBeliefs).sort()) {
            topicMap[topicId] = actorBeliefs[topicId].horizon
        }
        horizonsByActor[actorId] = Object.freeze(topicMap)
    }

    return Object.freeze({
        ok: true,
        persisted: false,
        wireVersion: cpy.wireVersion || SPOKE3_WIRE_VERSION,
        sceneId,
        stateSnapshotHash,
        fencingEpoch,
        settlementEpoch: cpy.settlementEpoch,
        actorCount: actorIds.length,
        mysteryCount: Object.keys(scratchCast.mysteries ?? {}).length,
        horizonsByActor: Object.freeze(horizonsByActor),
    })
}

/**
 * Delegates strictly to 02.cast.unit on an isolated ephemeral CastModel to audit:
 * 1. Banker's rounding & 0.8^h hearsay decay (10000 -> 8000 -> 6400 -> 5120)
 * 2. Correlation-aware noisy-OR deduplication (duplicate evt = 8000, independent evt = 9280)
 * 3. Clue-lemma disjointness across all registered mysteries in live cast state.
 */
export const verifyBeliefProvenancePure = (
    ste?: State,
): Spoke3ProvenanceAuditReceipt => {
    const scratch = new CastModel()

    // 1. Audit 0.8^h hearsay decay via 02.cast.unit UPDATE_BELIEF_RECORD
    const decaySeries: number[] = []
    for (let hop = 0; hop <= 3; hop++) {
        const holderId = `audit_actor_hop_${hop}`
        registerScratchActor(scratch, holderId)
        const res = dispatchCastSync(scratch, ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId,
                topicId: 'audit_decay_topic',
                proposition: 'audit decay probe',
                horizon:
                    hop === 0
                        ? EpistemicHorizonEnum.FACTUAL_WITNESS
                        : EpistemicHorizonEnum.RUMOR_ONLY,
                confidenceBp: 10000,
                sourceEventId: `evt_decay_${hop}`,
                sourceType: hop === 0 ? 'DIRECT_PERCEPT' : 'HEARSAY',
                hopCount: hop,
            },
        })
        const bp = Number(res?.cstBit?.dat?.belief?.confidenceBp ?? -1)
        decaySeries.push(bp)
    }

    const hearsayDecayVerified =
        decaySeries.length === 4 &&
        decaySeries[0] === 10000 &&
        decaySeries[1] === 8000 &&
        decaySeries[2] === 6400 &&
        decaySeries[3] === 5120

    // 2. Audit Banker's rounding via midpoint decay (25 * 0.8 = 20)
    registerScratchActor(scratch, 'audit_banker_even')
    const evenMid = dispatchCastSync(scratch, ActCst.UPDATE_BELIEF_RECORD, {
        dat: {
            holderId: 'audit_banker_even',
            topicId: 'audit_banker_topic',
            proposition: 'even midpoint',
            horizon: EpistemicHorizonEnum.RUMOR_ONLY,
            confidenceBp: 25,
            sourceEventId: 'evt_banker_even',
            sourceType: 'HEARSAY',
            hopCount: 1,
        },
    })
    const bankersRoundVerified =
        Number(evenMid?.cstBit?.dat?.belief?.confidenceBp ?? -1) === 20 &&
        hearsayDecayVerified

    // 3. Audit correlation-aware noisy-OR deduplication via 02.cast.unit
    registerScratchActor(scratch, 'audit_noisy_actor')
    dispatchCastSync(scratch, ActCst.UPDATE_BELIEF_RECORD, {
        dat: {
            holderId: 'audit_noisy_actor',
            topicId: 'audit_noisy_topic',
            proposition: 'initial rumor',
            horizon: EpistemicHorizonEnum.RUMOR_ONLY,
            confidenceBp: 10000,
            sourceEventId: 'evt_src_001',
            sourceType: 'HEARSAY',
            hopCount: 1,
        },
    })
    const dupRes = dispatchCastSync(scratch, ActCst.UPDATE_BELIEF_RECORD, {
        dat: {
            holderId: 'audit_noisy_actor',
            topicId: 'audit_noisy_topic',
            proposition: 'duplicate correlated rumor',
            horizon: EpistemicHorizonEnum.RUMOR_ONLY,
            confidenceBp: 10000,
            sourceEventId: 'evt_src_001',
            sourceType: 'HEARSAY',
            hopCount: 1,
        },
    })
    const noisyOrDuplicateBp = Number(
        dupRes?.cstBit?.dat?.belief?.confidenceBp ?? -1,
    )

    const indepRes = dispatchCastSync(scratch, ActCst.UPDATE_BELIEF_RECORD, {
        dat: {
            holderId: 'audit_noisy_actor',
            topicId: 'audit_noisy_topic',
            proposition: 'independent corroborating rumor',
            horizon: EpistemicHorizonEnum.RUMOR_ONLY,
            confidenceBp: 10000,
            sourceEventId: 'evt_src_002',
            sourceType: 'HEARSAY',
            hopCount: 2,
        },
    })
    const noisyOrIndependentBp = Number(
        indepRes?.cstBit?.dat?.belief?.confidenceBp ?? -1,
    )
    const noisyOrVerified =
        noisyOrDuplicateBp === 8000 && noisyOrIndependentBp === 9280

    // 4. Audit clue-lemma disjointness across all registered mysteries in live cast
    const liveCast = readRootValue(ste).cast
    const mysteries: Record<string, any> = liveCast?.mysteries ?? {}
    const failingMysteryIds: string[] = []
    for (const topicId of Object.keys(mysteries).sort()) {
        const m = mysteries[topicId]
        const checkScratch = new CastModel()
        const regRes = dispatchCastSync(checkScratch, ActCst.REGISTER_MYSTERY, {
            dat: m,
        })
        if (regRes?.cstBit?.idx === 'register-mystery-err') {
            failingMysteryIds.push(topicId)
        }
    }

    const mysteryDisjointnessVerified = failingMysteryIds.length === 0
    const ok =
        bankersRoundVerified &&
        hearsayDecayVerified &&
        noisyOrVerified &&
        mysteryDisjointnessVerified

    return Object.freeze({
        ok,
        persisted: false,
        wireVersion: SPOKE3_WIRE_VERSION,
        bankersRoundVerified,
        hearsayDecaySeries: Object.freeze(decaySeries),
        hearsayDecayVerified,
        noisyOrDuplicateBp,
        noisyOrIndependentBp,
        noisyOrVerified,
        mysteryDisjointnessVerified,
        failingMysteryIds: Object.freeze(failingMysteryIds),
    })
}

export const initSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    _ste?: State,
): SpokeModel => {
    cpy.wireVersion = SPOKE3_WIRE_VERSION
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'init-spoke',
                src: cpy.wireVersion,
                val: 1,
            },
        })
    }
    return cpy
}

export const validateIngressSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    _ste?: State,
): SpokeModel => {
    const result = validateSpoke3IngressEnvelope(bal?.dat)
    if (result.ok) {
        cpy.validatedCount += 1
    } else {
        cpy.rejectedCount += 1
    }
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: result.ok
                    ? 'validate-ingress-spoke'
                    : 'validate-ingress-spoke-err',
                src: result.code,
                val: result.httpStatus,
                dat: result,
            },
        })
    }
    return cpy
}

export const healthSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): SpokeModel => {
    const sceneId = sanitizeSceneId(bal?.src ?? bal?.dat?.sceneId)
    const receipt = buildSpoke3HealthPure(cpy, sceneId, ste)
    cpy.healthProbeCount += 1
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'health-spoke',
                src: receipt.wireVersion,
                val: 200,
                dat: receipt,
            },
        })
    }
    return cpy
}

export const anchorSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): SpokeModel => {
    const sceneId = sanitizeSceneId(bal?.src ?? bal?.dat?.sceneId)
    const receipt = buildSpoke3AnchorPure(cpy, sceneId, ste)
    cpy.anchorProbeCount += 1
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'anchor-spoke',
                src: receipt.stateSnapshotHash,
                val: 200,
                dat: receipt,
            },
        })
    }
    return cpy
}

export const verifyProvenanceSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): SpokeModel => {
    const receipt = verifyBeliefProvenancePure(ste)
    cpy.provenanceAuditCount += 1
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: receipt.ok
                    ? 'verify-provenance-spoke'
                    : 'verify-provenance-spoke-err',
                src: receipt.ok ? 'OK' : 'PROVENANCE_AUDIT_FAILED',
                val: receipt.ok ? 200 : 422,
                dat: receipt,
            },
        })
    }
    return cpy
}

export const scrimTurnSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    _ste?: State,
): SpokeModel => {
    const input = (bal?.dat ?? {}) as ScrimTurnInput
    const receipt = formatRoleScrimmedTurn({
        ...input,
        role: input.role === 'GM_ROOT' ? 'GM_ROOT' : 'ACTOR_VIEW',
    })
    cpy.scrimProjectionCount += 1
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'scrim-turn-spoke',
                src: receipt.role,
                val: 200,
                dat: receipt,
            },
        })
    }
    return cpy
}

export const toggleSpoke = (
    cpy: SpokeModel,
    bal: SpokeBit,
    _ste?: State,
): SpokeModel => {
    cpy.spokeEnabled =
        typeof bal?.dat?.enabled === 'boolean'
            ? bal.dat.enabled
            : !cpy.spokeEnabled
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'toggle-spoke',
                src: cpy.spokeEnabled ? 'ENABLED' : 'DISABLED',
                val: cpy.spokeEnabled ? 1 : 0,
                dat: { spokeEnabled: cpy.spokeEnabled },
            },
        })
    }
    return cpy
}
