import clone from 'clone-deep'
import * as ActCst from '../../02.cast.unit/cast.action.js'
import { CastModel } from '../../02.cast.unit/cast.model.js'
import { reducer as castReducer } from '../../02.cast.unit/cast.reduce.js'
import type State from '../../99.core/state.js'
import type SpokeBit from '../fce/spoke.bit.js'
import {
    MAX_SPOKE3_SETTLEMENT_RECEIPTS,
    SPOKE3_WIRE_VERSION,
    type ProjectionTier,
    type QuarantineSparkNote,
    type Spoke3CommitReceipt,
    type Spoke3PrepareReceipt,
    type Spoke3SettlementEnvelope,
    type Spoke3SettlementErrorCode,
    type Spoke3SettlementErrorReceipt,
} from '../fce/spoke.interface.js'
import type { SpokeModel } from '../spoke.model.js'
import {
    sanitizeSceneId,
    validateSpoke3IngressEnvelope,
} from './ingress.buzz.js'
import {
    cloneCastReadOnly,
    dispatchCastSync,
    syncSpokeSlice,
} from './spoke.buzz.js'

const UUID_V7_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const ALLOWED_SETTLEMENT_KEYS: ReadonlySet<string> = new Set([
    'wireVersion',
    'idempotencyKey',
    'sceneId',
    'expectedHRoot',
    'expectedEpoch',
    'somaticUpdates',
    'horizonUpdates',
    'beliefUpdates',
    'mysteryUpdates',
    'notes',
])

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

const SHA256_INIT = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
])

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n))

/**
 * Pure synchronous V8-portable FIPS 180-4 SHA-256 hex digest (zero node:crypto or binary buffer usage).
 */
export const sha256HexPure = (input: string): string => {
    const bytes = new TextEncoder().encode(input)
    const bitLen = bytes.length * 8
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
    const buf = new Uint8Array(paddedLen)
    buf.set(bytes)
    buf[bytes.length] = 0x80

    const view = new DataView(buf.buffer)
    const highBits = Math.floor(bitLen / 0x100000000)
    const lowBits = bitLen >>> 0
    view.setUint32(paddedLen - 8, highBits, false)
    view.setUint32(paddedLen - 4, lowBits, false)

    const h = new Uint32Array(SHA256_INIT)
    const w = new Uint32Array(64)

    for (let offset = 0; offset < paddedLen; offset += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(offset + i * 4, false)
        }
        for (let i = 16; i < 64; i++) {
            const s0 =
                rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
            const s1 =
                rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
        }

        let a = h[0]
        let b = h[1]
        let c = h[2]
        let d = h[3]
        let e = h[4]
        let f = h[5]
        let g = h[6]
        let hh = h[7]

        for (let i = 0; i < 64; i++) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
            const ch = (e & f) ^ (~e & g)
            const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
            const maj = (a & b) ^ (a & c) ^ (b & c)
            const temp2 = (S0 + maj) >>> 0

            hh = g
            g = f
            f = e
            e = (d + temp1) >>> 0
            d = c
            c = b
            b = a
            a = (temp1 + temp2) >>> 0
        }

        h[0] = (h[0] + a) >>> 0
        h[1] = (h[1] + b) >>> 0
        h[2] = (h[2] + c) >>> 0
        h[3] = (h[3] + d) >>> 0
        h[4] = (h[4] + e) >>> 0
        h[5] = (h[5] + f) >>> 0
        h[6] = (h[6] + g) >>> 0
        h[7] = (h[7] + hh) >>> 0
    }

    let hex = ''
    for (let i = 0; i < 8; i++) {
        hex += h[i].toString(16).padStart(8, '0')
    }
    return hex
}

export const canonicalJsonPure = (value: unknown): string => {
    if (value === null || value === undefined) return 'null'
    if (typeof value === 'boolean' || typeof value === 'number') {
        return JSON.stringify(Object.is(value, -0) ? 0 : value)
    }
    if (typeof value === 'string') return JSON.stringify(value)
    if (Array.isArray(value)) {
        return (
            '[' + value.map((item) => canonicalJsonPure(item)).join(',') + ']'
        )
    }
    if (typeof value === 'object') {
        const rec = value as Record<string, unknown>
        const keys = Object.keys(rec)
            .filter((k) => rec[k] !== undefined)
            .sort()
        return (
            '{' +
            keys
                .map((k) => JSON.stringify(k) + ':' + canonicalJsonPure(rec[k]))
                .join(',') +
            '}'
        )
    }
    return 'null'
}

export const isValidUuidV7 = (raw: unknown): boolean =>
    typeof raw === 'string' && UUID_V7_REGEX.test(raw.trim())

export const computeEpistemicSettlementDigest = (
    envelope: Spoke3SettlementEnvelope,
): string => {
    const canonical = canonicalJsonPure({
        sceneId: sanitizeSceneId(envelope.sceneId),
        expectedHRoot: envelope.expectedHRoot ?? null,
        expectedEpoch: envelope.expectedEpoch ?? null,
        somaticUpdates: envelope.somaticUpdates ?? [],
        horizonUpdates: envelope.horizonUpdates ?? [],
        beliefUpdates: envelope.beliefUpdates ?? [],
        mysteryUpdates: envelope.mysteryUpdates ?? [],
        notes: envelope.notes ?? [],
    })
    return sha256HexPure(canonical)
}

const makeErr = (
    httpStatus: 400 | 409 | 422,
    code: Spoke3SettlementErrorCode,
    sceneId: string,
    detail: string,
    idempotencyKey?: string,
): Spoke3SettlementErrorReceipt =>
    Object.freeze({
        ok: false,
        persisted: false,
        httpStatus,
        code,
        wireVersion: SPOKE3_WIRE_VERSION,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        sceneId,
        detail,
    })

const resolveTier = (tier?: ProjectionTier): ProjectionTier =>
    tier ?? 'TIER_3_CANON'

const readLiveHRoot = (ste?: State): string => {
    const scratch = cloneCastReadOnly(ste)
    const res = dispatchCastSync(scratch, ActCst.SEAL_CAST_SNAPSHOT, {
        idx: 'spoke3-read-hroot',
    })
    return (
        res?.cstBit?.src ||
        res?.cstBit?.dat?.stateSnapshotHash ||
        scratch.stateSnapshotHash ||
        ''
    )
}

const validateClosedSettlementShape = (
    raw: unknown,
    op: 'PREPARE' | 'COMMIT',
):
    | { ok: true; envelope: Spoke3SettlementEnvelope; sceneId: string }
    | { ok: false; error: Spoke3SettlementErrorReceipt } => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        return {
            ok: false,
            error: makeErr(
                400,
                'INVALID_ENVELOPE',
                'default-scene',
                'Settlement envelope must be a plain JSON object',
            ),
        }
    }

    const rec = raw as Record<string, unknown>
    const sceneId = sanitizeSceneId(rec.sceneId)

    for (const key of Object.keys(rec)) {
        if (!ALLOWED_SETTLEMENT_KEYS.has(key)) {
            return {
                ok: false,
                error: makeErr(
                    400,
                    'SCHEMA_VIOLATION',
                    sceneId,
                    `Unexpected settlement key '${key}' rejected by closed Spoke 3 schema`,
                ),
            }
        }
    }

    const ingress = validateSpoke3IngressEnvelope({
        wireVersion:
            typeof rec.wireVersion === 'string'
                ? rec.wireVersion
                : SPOKE3_WIRE_VERSION,
        operation: op,
        sceneId,
        payload: rec,
    })
    if (!ingress.ok) {
        return {
            ok: false,
            error: makeErr(
                ingress.httpStatus === 422 ? 422 : 400,
                ingress.code === 'OK' ? 'INVALID_ENVELOPE' : ingress.code,
                sceneId,
                ingress.detail,
            ),
        }
    }

    if (!isValidUuidV7(rec.idempotencyKey)) {
        return {
            ok: false,
            error: makeErr(
                400,
                'INVALID_IDEMPOTENCY_KEY',
                sceneId,
                'idempotencyKey must be a valid RFC 9562 UUIDv7 string',
            ),
        }
    }

    if (
        rec.expectedEpoch !== undefined &&
        (typeof rec.expectedEpoch !== 'number' ||
            !Number.isInteger(rec.expectedEpoch) ||
            rec.expectedEpoch < 0)
    ) {
        return {
            ok: false,
            error: makeErr(
                400,
                'INVALID_ENVELOPE',
                sceneId,
                'expectedEpoch must be a non-negative integer',
                String(rec.idempotencyKey),
            ),
        }
    }

    return {
        ok: true,
        sceneId,
        envelope: {
            ...(rec as unknown as Spoke3SettlementEnvelope),
            idempotencyKey: String(rec.idempotencyKey).trim().toLowerCase(),
            sceneId,
        },
    }
}

interface ScratchApplySummary {
    ok: true
    scratchCast: CastModel
    projectedHRoot: string
    appliedTier3Count: number
    quarantinedTier2Count: number
    discardedTier1Count: number
    quarantinedSparks: QuarantineSparkNote[]
}

const applySettlementToScratchCast = (
    baseCast: CastModel,
    envelope: Spoke3SettlementEnvelope,
    sceneId: string,
): ScratchApplySummary | { ok: false; error: Spoke3SettlementErrorReceipt } => {
    const scratch = new CastModel()
    Object.assign(scratch, clone(baseCast, true))

    let appliedTier3Count = 0
    let quarantinedTier2Count = 0
    let discardedTier1Count = 0
    const quarantinedSparks: QuarantineSparkNote[] = []

    // 1. Classify unstructured notes under Three-Tier Projection Policy
    for (const note of envelope.notes ?? []) {
        const tier = resolveTier(note.tier)
        if (tier === 'TIER_1_NOISE') {
            discardedTier1Count += 1
        } else if (tier === 'TIER_2_HARVEST') {
            quarantinedTier2Count += 1
            quarantinedSparks.push({ ...note, tier: 'TIER_2_HARVEST' })
        } else {
            appliedTier3Count += 1
        }
    }

    // 2. Apply somatic & inventory updates via 02.cast.unit (enforces hand-capacity SAT)
    for (const u of envelope.somaticUpdates ?? []) {
        const tier = resolveTier(u.tier)
        if (tier === 'TIER_1_NOISE') {
            discardedTier1Count += 1
            continue
        }
        if (tier === 'TIER_2_HARVEST') {
            quarantinedTier2Count += 1
            quarantinedSparks.push({
                sparkId: `spark_somatic_${u.actorId}`,
                actorId: u.actorId,
                tier: 'TIER_2_HARVEST',
                summary: `Quarantined somatic delta for ${u.actorId}`,
            })
            continue
        }

        const existingActor = scratch.actors[u.actorId]
        if (!existingActor) {
            return {
                ok: false,
                error: makeErr(
                    422,
                    'ACTOR_NOT_FOUND',
                    sceneId,
                    `Cannot apply somatic settlement: actor '${u.actorId}' not registered`,
                    envelope.idempotencyKey,
                ),
            }
        }

        const dropSet = new Set(u.dropItemIds ?? [])
        const nextInventory = Array.isArray(u.inventory)
            ? clone(u.inventory)
            : existingActor.inventory.filter(
                  (slot) => !dropSet.has(slot.itemId),
              )

        const nextSomatic = {
            ...existingActor.somatic,
            ...(u.somaticPatch ?? {}),
        }

        // Apply inventory drop/replace first on scratch, then verify via 02.cast.unit UPDATE_SOMATIC_MASK
        // (and REGISTER_ACTOR SAT guard) so occupiedHands <= availableArms is strictly enforced.
        const totalOccupiedHands = nextInventory.reduce(
            (sum, s) =>
                sum + Math.max(0, Math.trunc(Number(s.occupiesHands ?? 0))),
            0,
        )
        if (totalOccupiedHands > nextSomatic.availableArms) {
            return {
                ok: false,
                error: makeErr(
                    422,
                    'SOMATIC_HAND_CAPACITY_EXCEEDED',
                    sceneId,
                    `Hand-capacity SAT violation for '${u.actorId}': occupiedHands=${totalOccupiedHands} > availableArms=${nextSomatic.availableArms}`,
                    envelope.idempotencyKey,
                ),
            }
        }

        existingActor.inventory = nextInventory
        const somRes = dispatchCastSync(scratch, ActCst.UPDATE_SOMATIC_MASK, {
            dat: {
                actorId: u.actorId,
                somatic: nextSomatic,
            },
        })
        if (somRes?.cstBit?.idx === 'update-somatic-mask-err') {
            return {
                ok: false,
                error: makeErr(
                    422,
                    'SOMATIC_HAND_CAPACITY_EXCEEDED',
                    sceneId,
                    String(
                        somRes?.cstBit?.src ?? 'SOMATIC_HAND_CAPACITY_EXCEEDED',
                    ),
                    envelope.idempotencyKey,
                ),
            }
        }
        appliedTier3Count += 1
    }

    // 3. Apply mystery updates via 02.cast.unit (enforces clue-lemma disjointness)
    for (const m of envelope.mysteryUpdates ?? []) {
        const tier = resolveTier(m.tier)
        if (tier === 'TIER_1_NOISE') {
            discardedTier1Count += 1
            continue
        }
        if (tier === 'TIER_2_HARVEST') {
            quarantinedTier2Count += 1
            quarantinedSparks.push({
                sparkId: `spark_mystery_${m.topicId}`,
                tier: 'TIER_2_HARVEST',
                summary: `Quarantined mystery contract '${m.topicId}'`,
            })
            continue
        }
        const mysRes = dispatchCastSync(scratch, ActCst.REGISTER_MYSTERY, {
            dat: {
                topicId: m.topicId,
                summary: m.summary,
                bannedAttenuationTokens: m.bannedAttenuationTokens,
                permittedClueTokens: m.permittedClueTokens,
            },
        })
        if (mysRes?.cstBit?.idx === 'register-mystery-err') {
            return {
                ok: false,
                error: makeErr(
                    422,
                    'CLUE_LEMMA_DISJOINTNESS_VIOLATION',
                    sceneId,
                    String(
                        mysRes?.cstBit?.src ??
                            'CLUE_LEMMA_DISJOINTNESS_VIOLATION',
                    ),
                    envelope.idempotencyKey,
                ),
            }
        }
        appliedTier3Count += 1
    }

    // 4. Apply horizon overrides via 02.cast.unit
    for (const h of envelope.horizonUpdates ?? []) {
        const tier = resolveTier(h.tier)
        if (tier === 'TIER_1_NOISE') {
            discardedTier1Count += 1
            continue
        }
        if (tier === 'TIER_2_HARVEST') {
            quarantinedTier2Count += 1
            quarantinedSparks.push({
                sparkId: `spark_horizon_${h.holderId}_${h.topicId}`,
                actorId: h.holderId,
                tier: 'TIER_2_HARVEST',
                summary: `Quarantined horizon shift '${h.topicId}' -> ${h.horizon}`,
            })
            continue
        }
        const horRes = dispatchCastSync(scratch, ActCst.OVERRIDE_HORIZON, {
            dat: {
                holderId: h.holderId,
                topicId: h.topicId,
                horizon: h.horizon,
                proposition: h.proposition ?? '',
            },
        })
        if (horRes?.cstBit?.idx === 'override-horizon-err') {
            return {
                ok: false,
                error: makeErr(
                    422,
                    'SETTLEMENT_VALIDATION_FAILED',
                    sceneId,
                    String(horRes?.cstBit?.src ?? 'OVERRIDE_HORIZON_FAILED'),
                    envelope.idempotencyKey,
                ),
            }
        }
        appliedTier3Count += 1
    }

    // 5. Apply belief records via 02.cast.unit (with vocal-motor hearsay feasibility check)
    for (const b of envelope.beliefUpdates ?? []) {
        const tier = resolveTier(b.tier)
        if (tier === 'TIER_1_NOISE') {
            discardedTier1Count += 1
            continue
        }
        if (tier === 'TIER_2_HARVEST') {
            quarantinedTier2Count += 1
            quarantinedSparks.push({
                sparkId: `spark_belief_${b.holderId}_${b.topicId}`,
                actorId: b.holderId,
                tier: 'TIER_2_HARVEST',
                summary: `Quarantined belief update '${b.topicId}'`,
            })
            continue
        }

        if (b.sourceType === 'HEARSAY' && b.speakerActorId) {
            const speaker = scratch.actors[b.speakerActorId]
            if (speaker && speaker.somatic?.vocalImpairmentFlag === true) {
                return {
                    ok: false,
                    error: makeErr(
                        422,
                        'VOCAL_IMPAIRMENT_HEARSAY_BLOCKED',
                        sceneId,
                        `Vocal-motor hearsay blocked: speaker '${b.speakerActorId}' has vocalImpairmentFlag=true`,
                        envelope.idempotencyKey,
                    ),
                }
            }
        }

        const belRes = dispatchCastSync(scratch, ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: b.holderId,
                topicId: b.topicId,
                proposition: b.proposition,
                horizon: b.horizon,
                confidenceBp: b.confidenceBp,
                sourceEventId: b.sourceEventId,
                sourceType: b.sourceType,
                hopCount: b.hopCount,
            },
        })
        if (belRes?.cstBit?.idx === 'update-belief-record-err') {
            return {
                ok: false,
                error: makeErr(
                    422,
                    'SETTLEMENT_VALIDATION_FAILED',
                    sceneId,
                    String(belRes?.cstBit?.src ?? 'UPDATE_BELIEF_FAILED'),
                    envelope.idempotencyKey,
                ),
            }
        }
        appliedTier3Count += 1
    }

    const sealRes = dispatchCastSync(scratch, ActCst.SEAL_CAST_SNAPSHOT, {
        idx: 'spoke3-scratch-seal',
    })
    const projectedHRoot: string =
        sealRes?.cstBit?.src ||
        sealRes?.cstBit?.dat?.stateSnapshotHash ||
        scratch.stateSnapshotHash ||
        ''

    return {
        ok: true,
        scratchCast: scratch,
        projectedHRoot,
        appliedTier3Count,
        quarantinedTier2Count,
        discardedTier1Count,
        quarantinedSparks,
    }
}

export const prepareSpokeSettlementPure = (
    cpy: SpokeModel,
    rawEnvelope: unknown,
    ste?: State,
): Spoke3PrepareReceipt | Spoke3SettlementErrorReceipt => {
    const validated = validateClosedSettlementShape(rawEnvelope, 'PREPARE')
    if (!validated.ok) {
        return (validated as { ok: false; error: Spoke3SettlementErrorReceipt })
            .error
    }

    const { envelope, sceneId } = validated as {
        ok: true
        envelope: Spoke3SettlementEnvelope
        sceneId: string
    }
    const key = envelope.idempotencyKey
    const payloadDigest = computeEpistemicSettlementDigest(envelope)

    // Guard against reusing an already-committed key with mismatched payload
    const committed = cpy.committedReceipts[key]
    if (committed && committed.payloadDigest !== payloadDigest) {
        return makeErr(
            409,
            'IDEMPOTENCY_PAYLOAD_MISMATCH',
            sceneId,
            `UUIDv7 '${key}' already committed with different payloadDigest`,
            key,
        )
    }

    if (
        envelope.expectedEpoch !== undefined &&
        envelope.expectedEpoch !== cpy.settlementEpoch
    ) {
        return makeErr(
            409,
            'EPOCH_CONFLICT',
            sceneId,
            `Stale settlement epoch: expected=${envelope.expectedEpoch} live=${cpy.settlementEpoch}`,
            key,
        )
    }

    const liveHRoot = readLiveHRoot(ste)
    if (
        envelope.expectedHRoot !== undefined &&
        envelope.expectedHRoot.trim().length > 0 &&
        envelope.expectedHRoot.trim() !== liveHRoot
    ) {
        return makeErr(
            409,
            'CANON_HASH_DRIFT',
            sceneId,
            `Stale expectedHRoot: expected=${envelope.expectedHRoot} live=${liveHRoot}`,
            key,
        )
    }

    const baseCast = cloneCastReadOnly(ste)
    const scratchOutcome = applySettlementToScratchCast(
        baseCast,
        envelope,
        sceneId,
    )
    if (!scratchOutcome.ok) {
        return (
            scratchOutcome as {
                ok: false
                error: Spoke3SettlementErrorReceipt
            }
        ).error
    }

    const outcome = scratchOutcome as ScratchApplySummary

    cpy.preparedIntents[key] = Object.freeze({
        idempotencyKey: key,
        sceneId,
        payloadDigest,
        baseHRoot: liveHRoot,
        projectedHRoot: outcome.projectedHRoot,
        expectedEpoch: cpy.settlementEpoch,
        appliedTier3Count: outcome.appliedTier3Count,
        quarantinedTier2Count: outcome.quarantinedTier2Count,
        discardedTier1Count: outcome.discardedTier1Count,
        envelope: clone(envelope),
    })

    return Object.freeze({
        ok: true,
        persisted: false,
        prepared: true,
        wireVersion: SPOKE3_WIRE_VERSION,
        idempotencyKey: key,
        sceneId,
        payloadDigest,
        baseHRoot: liveHRoot,
        projectedHRoot: outcome.projectedHRoot,
        settlementEpoch: cpy.settlementEpoch,
        appliedTier3Count: outcome.appliedTier3Count,
        quarantinedTier2Count: outcome.quarantinedTier2Count,
        discardedTier1Count: outcome.discardedTier1Count,
    })
}

export const commitSpokeSettlementPure = (
    cpy: SpokeModel,
    rawEnvelope: unknown,
    ste?: State,
): Spoke3CommitReceipt | Spoke3SettlementErrorReceipt => {
    const validated = validateClosedSettlementShape(rawEnvelope, 'COMMIT')
    if (!validated.ok) {
        return (validated as { ok: false; error: Spoke3SettlementErrorReceipt })
            .error
    }

    const { envelope: incoming, sceneId } = validated as {
        ok: true
        envelope: Spoke3SettlementEnvelope
        sceneId: string
    }
    const key = incoming.idempotencyKey

    // Allow slim commit referencing an already-prepared intent by idempotencyKey
    const prepared = cpy.preparedIntents[key]
    const hasInlineMutations =
        incoming.somaticUpdates !== undefined ||
        incoming.horizonUpdates !== undefined ||
        incoming.beliefUpdates !== undefined ||
        incoming.mysteryUpdates !== undefined ||
        incoming.notes !== undefined

    const effectiveEnvelope: Spoke3SettlementEnvelope =
        !hasInlineMutations && prepared ? prepared.envelope : incoming
    const payloadDigest = computeEpistemicSettlementDigest(effectiveEnvelope)

    // 1. Check committedReceipts[idempotencyKey] FIRST for exact-once UUIDv7 replay
    const existing = cpy.committedReceipts[key]
    if (existing) {
        if (hasInlineMutations && existing.payloadDigest !== payloadDigest) {
            return makeErr(
                409,
                'IDEMPOTENCY_PAYLOAD_MISMATCH',
                sceneId,
                `UUIDv7 '${key}' already committed with payloadDigest=${existing.payloadDigest}`,
                key,
            )
        }
        return Object.freeze({
            ...existing,
            replayed: true,
        })
    }

    // 2. Enforce monotonic epoch & H_root drift traps before mutating live state
    if (
        effectiveEnvelope.expectedEpoch !== undefined &&
        effectiveEnvelope.expectedEpoch !== cpy.settlementEpoch
    ) {
        return makeErr(
            409,
            'EPOCH_CONFLICT',
            sceneId,
            `Stale settlement epoch on commit: expected=${effectiveEnvelope.expectedEpoch} live=${cpy.settlementEpoch}`,
            key,
        )
    }

    const previousHRoot = readLiveHRoot(ste)
    if (
        effectiveEnvelope.expectedHRoot !== undefined &&
        effectiveEnvelope.expectedHRoot.trim().length > 0 &&
        effectiveEnvelope.expectedHRoot.trim() !== previousHRoot
    ) {
        return makeErr(
            409,
            'CANON_HASH_DRIFT',
            sceneId,
            `Stale expectedHRoot on commit: expected=${effectiveEnvelope.expectedHRoot} live=${previousHRoot}`,
            key,
        )
    }

    // 3. Validate & build complete next CastModel atomically on scratch before touching live cast
    const baseCast = cloneCastReadOnly(ste)
    const scratchOutcome = applySettlementToScratchCast(
        baseCast,
        effectiveEnvelope,
        sceneId,
    )
    if (!scratchOutcome.ok) {
        return (
            scratchOutcome as {
                ok: false
                error: Spoke3SettlementErrorReceipt
            }
        ).error
    }

    const outcome = scratchOutcome as ScratchApplySummary

    // 4. Commit atomically into live 02.cast.unit slice
    const liveCast = (ste as any)?.value?.cast
    if (liveCast && typeof liveCast === 'object') {
        Object.assign(liveCast, outcome.scratchCast)
    }

    // Record Tier 2 quarantined sparks (never written into 02.cast.unit)
    for (const spark of outcome.quarantinedSparks) {
        cpy.quarantinedSparks.push(Object.freeze({ ...spark }))
    }

    cpy.settlementEpoch += 1
    delete cpy.preparedIntents[key]

    const receipt: Spoke3CommitReceipt = Object.freeze({
        ok: true,
        persisted: true,
        replayed: false,
        wireVersion: SPOKE3_WIRE_VERSION,
        idempotencyKey: key,
        sceneId,
        payloadDigest,
        previousHRoot,
        resultingHRoot: outcome.projectedHRoot,
        settlementEpoch: cpy.settlementEpoch,
        appliedTier3Count: outcome.appliedTier3Count,
        quarantinedTier2Count: outcome.quarantinedTier2Count,
        discardedTier1Count: outcome.discardedTier1Count,
    })

    cpy.committedReceipts[key] = receipt
    cpy.committedOrder.push(key)
    while (cpy.committedOrder.length > MAX_SPOKE3_SETTLEMENT_RECEIPTS) {
        const evicted = cpy.committedOrder.shift()
        if (evicted) delete cpy.committedReceipts[evicted]
    }

    return receipt
}

export const prepareSpokeSettlement = (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): SpokeModel => {
    const result = prepareSpokeSettlementPure(cpy, bal?.dat, ste)
    syncSpokeSlice(cpy, ste)
    if (bal?.slv) {
        const okReceipt = result as Spoke3PrepareReceipt
        const errReceipt = result as Spoke3SettlementErrorReceipt
        bal.slv({
            spkBit: {
                idx: result.ok
                    ? 'prepare-spoke-settlement'
                    : 'prepare-spoke-settlement-err',
                src: result.ok ? okReceipt.projectedHRoot : errReceipt.code,
                val: result.ok ? 200 : errReceipt.httpStatus,
                dat: result,
            },
        })
    }
    return cpy
}

export const commitSpokeSettlement = (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): SpokeModel => {
    const result = commitSpokeSettlementPure(cpy, bal?.dat, ste)
    syncSpokeSlice(cpy, ste)
    if (bal?.slv) {
        const okReceipt = result as Spoke3CommitReceipt
        const errReceipt = result as Spoke3SettlementErrorReceipt
        bal.slv({
            spkBit: {
                idx: result.ok
                    ? 'commit-spoke-settlement'
                    : 'commit-spoke-settlement-err',
                src: result.ok ? okReceipt.resultingHRoot : errReceipt.code,
                val: result.ok ? 200 : errReceipt.httpStatus,
                dat: result,
            },
        })
    }
    return cpy
}

export const listSpokeSettlements = (
    cpy: SpokeModel,
    bal: SpokeBit,
    _ste?: State,
): SpokeModel => {
    const committed = cpy.committedOrder
        .map((k) => cpy.committedReceipts[k])
        .filter(Boolean)
    const prepared = Object.values(cpy.preparedIntents)
    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'list-spoke-settlements',
                val: committed.length,
                lst: committed,
                dat: {
                    settlementEpoch: cpy.settlementEpoch,
                    preparedCount: prepared.length,
                    committedCount: committed.length,
                    quarantinedSparkCount: cpy.quarantinedSparks.length,
                    prepared,
                    committed,
                },
            },
        })
    }
    return cpy
}
