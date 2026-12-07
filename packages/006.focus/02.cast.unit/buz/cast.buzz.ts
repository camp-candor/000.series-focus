import { createHash } from 'node:crypto'
import type { CastModel } from '../cast.model.js'
import type CastBit from '../fce/cast.bit.js'
import type State from '../../99.core/state.js'
import type {
    ActorDossier,
    InventorySlot,
    SomaticVector,
} from '../fce/dossier.interface.js'
import type { UnresolvedMysteryContract } from '../fce/belief.interface.js'

export const BP_MIN = 0
export const BP_MAX = 10000

/**
 * Deterministic Banker's rounding (round-half-to-even) to avoid floating-point drift.
 */
export const bankersRound = (value: number): number => {
    if (!Number.isFinite(value)) return 0
    const floorVal = Math.floor(value)
    const diff = value - floorVal
    if (Math.abs(diff - 0.5) < 1e-12) {
        return floorVal % 2 === 0 ? floorVal : floorVal + 1
    }
    return Math.round(value)
}

export const clampBp = (value: number): number => {
    const rounded = bankersRound(value)
    if (rounded < BP_MIN) return BP_MIN
    if (rounded > BP_MAX) return BP_MAX
    return rounded
}

const normalizeToken = (token: string): string => token.trim().toLowerCase()

/**
 * Recursively serializes any JSON-compatible value with lexicographically sorted keys
 * so SHA-256 H_root digests are bit-identical regardless of property insertion order.
 */
export const canonicalStringify = (value: unknown): string => {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value)
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalStringify(item)).join(',')}]`
    }
    const obj = value as Record<string, unknown>
    const sortedKeys = Object.keys(obj).sort()
    const entries = sortedKeys
        .filter((k) => obj[k] !== undefined)
        .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
    return `{${entries.join(',')}}`
}

/**
 * Computes the deterministic SHA-256 stateSnapshotHash (H_root) over the entire cast state.
 */
export const computeCastSnapshotHash = (cpy: CastModel): string => {
    const sortedActorIds = Object.keys(cpy.actors).sort()
    const actorsPayload: Record<string, ActorDossier> = {}
    for (const id of sortedActorIds) {
        actorsPayload[id] = cpy.actors[id]
    }

    const sortedHolderIds = Object.keys(cpy.beliefs).sort()
    const beliefsPayload: Record<string, Record<string, unknown>> = {}
    for (const holderId of sortedHolderIds) {
        const topics = cpy.beliefs[holderId] || {}
        const sortedTopicIds = Object.keys(topics).sort()
        beliefsPayload[holderId] = {}
        for (const topicId of sortedTopicIds) {
            beliefsPayload[holderId][topicId] = topics[topicId]
        }
    }

    const sortedMysteryIds = Object.keys(cpy.mysteries).sort()
    const mysteriesPayload: Record<string, UnresolvedMysteryContract> = {}
    for (const topicId of sortedMysteryIds) {
        mysteriesPayload[topicId] = cpy.mysteries[topicId]
    }

    const canonical = canonicalStringify({
        actors: actorsPayload,
        beliefs: beliefsPayload,
        mysteries: mysteriesPayload,
    })

    return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

/**
 * Validates that total hands occupied by inventory slots do not exceed availableArms.
 */
export const validateHandCapacity = (
    availableArms: number,
    inventory: InventorySlot[],
): {
    ok: boolean
    occupiedHands: number
    availableArms: number
    error?: string
} => {
    const occupiedHands = inventory.reduce(
        (sum, slot) => sum + Math.max(0, Math.floor(slot.occupiesHands)),
        0,
    )
    if (occupiedHands > availableArms) {
        return {
            ok: false,
            occupiedHands,
            availableArms,
            error: `SOMATIC_HAND_CAPACITY_EXCEEDED: occupied=${occupiedHands} available=${availableArms}`,
        }
    }
    return { ok: true, occupiedHands, availableArms }
}

/**
 * Validates that permittedClueTokens and bannedAttenuationTokens share zero normalized tokens.
 */
export const validateClueLemmaDisjointness = (
    contract: UnresolvedMysteryContract,
): { ok: boolean; overlappingTokens: string[] } => {
    const bannedSet = new Set(
        contract.bannedAttenuationTokens.map(normalizeToken).filter(Boolean),
    )
    const overlappingTokens: string[] = []
    for (const clue of contract.permittedClueTokens) {
        const norm = normalizeToken(clue)
        if (norm && bannedSet.has(norm)) {
            overlappingTokens.push(norm)
        }
    }
    return {
        ok: overlappingTokens.length === 0,
        overlappingTokens: Array.from(new Set(overlappingTokens)).sort(),
    }
}

const normalizeSomatic = (somatic: SomaticVector): SomaticVector => ({
    availableArms: Math.max(0, Math.floor(somatic.availableArms)),
    bannedKineticVerbs: Array.from(
        new Set(
            (somatic.bannedKineticVerbs || [])
                .map(normalizeToken)
                .filter(Boolean),
        ),
    ).sort(),
    visualAcuityBp: clampBp(somatic.visualAcuityBp),
    auditoryThresholdCdB: bankersRound(somatic.auditoryThresholdCdB),
    vocalImpairmentFlag: Boolean(somatic.vocalImpairmentFlag),
})

export const initCast = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    cpy.idx = bal?.idx || 'cast00'
    cpy.actors = {}
    cpy.beliefs = {}
    cpy.mysteries = {}
    cpy.snapshotVersion = 0
    cpy.stateSnapshotHash = computeCastSnapshotHash(cpy)

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'init-cast',
                dat: {
                    idx: cpy.idx,
                    stateSnapshotHash: cpy.stateSnapshotHash,
                    snapshotVersion: cpy.snapshotVersion,
                },
            },
        })
    }
    return cpy
}

export const registerActor = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    const raw = bal?.dat as ActorDossier | undefined
    if (!raw || !raw.actorId || typeof raw.actorId !== 'string') {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'register-actor-err',
                    dat: {
                        ok: false,
                        error: 'INVALID_ACTOR_DOSSIER: missing actorId',
                    },
                },
            })
        }
        return cpy
    }

    const normalizedSomatic = normalizeSomatic(raw.somatic)
    const inventory = Array.isArray(raw.inventory) ? raw.inventory : []
    const handCheck = validateHandCapacity(
        normalizedSomatic.availableArms,
        inventory,
    )

    if (!handCheck.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'register-actor-err',
                    dat: { ok: false, error: handCheck.error },
                },
            })
        }
        return cpy
    }

    const escalationTier = Math.min(
        5,
        Math.max(1, Math.floor(raw.escalationCeiling?.maxTier ?? 3)),
    )
    const dossier: ActorDossier = {
        actorId: raw.actorId.trim(),
        displayName: (raw.displayName || raw.actorId).trim(),
        surfaceWant: raw.surfaceWant || '',
        actualWant: raw.actualWant || '',
        somatic: normalizedSomatic,
        inventory: inventory.map((slot) => ({
            slotId: slot.slotId,
            itemId: slot.itemId,
            occupiesHands: Math.max(0, Math.floor(slot.occupiesHands)),
            ...(slot.massGrams !== undefined
                ? { massGrams: Math.max(0, bankersRound(slot.massGrams)) }
                : {}),
        })),
        voiceRail: {
            registerTag: raw.voiceRail?.registerTag || 'neutral',
            idiolectTics: [...(raw.voiceRail?.idiolectTics || [])],
            bannedVocabulary: Array.from(
                new Set(
                    (raw.voiceRail?.bannedVocabulary || [])
                        .map(normalizeToken)
                        .filter(Boolean),
                ),
            ).sort(),
            ...(raw.voiceRail?.fewShotLines
                ? { fewShotLines: [...raw.voiceRail.fewShotLines] }
                : {}),
        },
        escalationCeiling: {
            maxTier: escalationTier,
            breakCondition: raw.escalationCeiling?.breakCondition || '',
        },
        refusalVectors: [...(raw.refusalVectors || [])],
        ...(raw.tags ? { tags: [...raw.tags].sort() } : {}),
    }

    cpy.actors[dossier.actorId] = dossier
    if (!cpy.beliefs[dossier.actorId]) {
        cpy.beliefs[dossier.actorId] = {}
    }

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'register-actor',
                dat: { ok: true, actor: dossier },
            },
        })
    }
    return cpy
}

export const readActor = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    const actorId = bal?.idx || bal?.dat?.actorId
    const actor = actorId ? cpy.actors[actorId] || null : null
    const beliefs = actorId ? cpy.beliefs[actorId] || {} : {}

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'read-actor',
                dat: {
                    ok: actor !== null,
                    actor,
                    beliefs,
                },
            },
        })
    }
    return cpy
}

export const updateSomaticMask = (
    cpy: CastModel,
    bal: CastBit,
    _ste?: State,
) => {
    const actorId = bal?.idx || bal?.dat?.actorId
    const patch = (bal?.dat?.somatic ?? bal?.dat) as
        Partial<SomaticVector> | undefined

    if (!actorId || !cpy.actors[actorId] || !patch) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'update-somatic-mask-err',
                    dat: {
                        ok: false,
                        error: 'ACTOR_NOT_FOUND_OR_INVALID_PATCH',
                    },
                },
            })
        }
        return cpy
    }

    const existing = cpy.actors[actorId]
    const merged: SomaticVector = normalizeSomatic({
        availableArms: patch.availableArms ?? existing.somatic.availableArms,
        bannedKineticVerbs:
            patch.bannedKineticVerbs ?? existing.somatic.bannedKineticVerbs,
        visualAcuityBp: patch.visualAcuityBp ?? existing.somatic.visualAcuityBp,
        auditoryThresholdCdB:
            patch.auditoryThresholdCdB ?? existing.somatic.auditoryThresholdCdB,
        vocalImpairmentFlag:
            patch.vocalImpairmentFlag ?? existing.somatic.vocalImpairmentFlag,
    })

    const handCheck = validateHandCapacity(
        merged.availableArms,
        existing.inventory,
    )
    if (!handCheck.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'update-somatic-mask-err',
                    dat: { ok: false, error: handCheck.error },
                },
            })
        }
        return cpy
    }

    existing.somatic = merged

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'update-somatic-mask',
                dat: { ok: true, actorId, somatic: merged },
            },
        })
    }
    return cpy
}

export const registerMystery = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    const contract = bal?.dat as UnresolvedMysteryContract | undefined
    if (!contract || !contract.topicId) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'register-mystery-err',
                    dat: {
                        ok: false,
                        error: 'INVALID_MYSTERY_CONTRACT: missing topicId',
                    },
                },
            })
        }
        return cpy
    }

    const disjointCheck = validateClueLemmaDisjointness(contract)
    if (!disjointCheck.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cstBit: {
                    idx: 'register-mystery-err',
                    dat: {
                        ok: false,
                        error: `CLUE_LEMMA_DISJOINTNESS_VIOLATION: overlap=[${disjointCheck.overlappingTokens.join(',')}]`,
                        overlappingTokens: disjointCheck.overlappingTokens,
                    },
                },
            })
        }
        return cpy
    }

    const normalized: UnresolvedMysteryContract = {
        topicId: contract.topicId.trim(),
        summary: contract.summary || '',
        bannedAttenuationTokens: Array.from(
            new Set(
                contract.bannedAttenuationTokens
                    .map(normalizeToken)
                    .filter(Boolean),
            ),
        ).sort(),
        permittedClueTokens: Array.from(
            new Set(
                contract.permittedClueTokens
                    .map(normalizeToken)
                    .filter(Boolean),
            ),
        ).sort(),
    }

    cpy.mysteries[normalized.topicId] = normalized

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'register-mystery',
                dat: { ok: true, mystery: normalized },
            },
        })
    }
    return cpy
}

export const listActors = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    const lst = Object.keys(cpy.actors).sort()
    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'list-actors',
                lst,
                dat: {
                    count: lst.length,
                    actors: lst.map((id) => cpy.actors[id]),
                },
            },
        })
    }
    return cpy
}

export const sealCastSnapshot = (
    cpy: CastModel,
    bal: CastBit,
    _ste?: State,
) => {
    for (const mystery of Object.values(cpy.mysteries)) {
        const disjointCheck = validateClueLemmaDisjointness(mystery)
        if (!disjointCheck.ok) {
            if (bal?.slv != null) {
                bal.slv({
                    cstBit: {
                        idx: 'seal-cast-snapshot-err',
                        dat: {
                            ok: false,
                            error: `CLUE_LEMMA_DISJOINTNESS_VIOLATION:${mystery.topicId}`,
                            overlappingTokens: disjointCheck.overlappingTokens,
                        },
                    },
                })
            }
            return cpy
        }
    }

    const hash = computeCastSnapshotHash(cpy)
    cpy.stateSnapshotHash = hash
    cpy.snapshotVersion += 1

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'seal-cast-snapshot',
                dat: {
                    ok: true,
                    stateSnapshotHash: hash,
                    snapshotVersion: cpy.snapshotVersion,
                    actorCount: Object.keys(cpy.actors).length,
                    mysteryCount: Object.keys(cpy.mysteries).length,
                },
            },
        })
    }
    return cpy
}

export const purgeCast = (cpy: CastModel, bal: CastBit, _ste?: State) => {
    cpy.actors = {}
    cpy.beliefs = {}
    cpy.mysteries = {}
    cpy.snapshotVersion = 0
    cpy.stateSnapshotHash = ''

    if (bal?.slv != null) {
        bal.slv({
            cstBit: {
                idx: 'purge-cast',
                dat: { ok: true },
            },
        })
    }
    return cpy
}
