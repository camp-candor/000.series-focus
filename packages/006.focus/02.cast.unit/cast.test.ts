import { describe, it, expect, beforeEach } from 'vitest'
import sim, { ActCst } from '../hunt.js'
import {
    bankersRound,
    computeCastSnapshotHash,
    validateClueLemmaDisjointness,
} from './buz/cast.buzz.js'
import {
    computeHearsayDecayedConfidenceBp,
    mergeNoisyOrConfidenceBp,
} from './buz/belief.buzz.js'
import { EpistemicHorizonEnum } from './fce/belief.interface.js'
import type { ActorDossier } from './fce/dossier.interface.js'
import { CastModel } from './cast.model.js'

const makeActor = (actorId: string, availableArms = 2): ActorDossier => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Maintain composure',
    actualWant: 'Hide missing ledger key',
    somatic: {
        availableArms,
        bannedKineticVerbs: ['sprint', 'vault'],
        visualAcuityBp: 9500,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [
        {
            slotId: 'held_primary',
            itemId: 'item_brass_key',
            occupiesHands: 1,
            massGrams: 40,
        },
    ],
    voiceRail: {
        registerTag: 'clipped_declarative',
        idiolectTics: ['counts pauses'],
        bannedVocabulary: ['confess'],
    },
    escalationCeiling: {
        maxTier: 4,
        breakCondition: 'Direct confrontation with physical evidence',
    },
    refusalVectors: [
        {
            refusalId: 'ref_01',
            prohibition: 'Will never voluntarily surrender the key',
        },
    ],
})

describe('02.cast.unit -- Character Dossier Registry Foundation', () => {
    beforeEach(async () => {
        await sim.hunt(ActCst.INIT_CAST, { idx: 'cast-test' })
    })

    it('produces deterministic H_root hashes regardless of actor registration order', async () => {
        const alpha = makeActor('actor_alpha')
        const beta = makeActor('actor_beta')

        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: alpha })
        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: beta })
        const sealAB = await sim.hunt(ActCst.SEAL_CAST_SNAPSHOT, {})

        await sim.hunt(ActCst.INIT_CAST, { idx: 'cast-test' })
        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: beta })
        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: alpha })
        const sealBA = await sim.hunt(ActCst.SEAL_CAST_SNAPSHOT, {})

        expect(sealAB.cstBit.dat.ok).toBe(true)
        expect(sealAB.cstBit.dat.stateSnapshotHash).toMatch(/^[a-f0-9]{64}$/)
        expect(sealAB.cstBit.dat.stateSnapshotHash).toBe(
            sealBA.cstBit.dat.stateSnapshotHash,
        )
    })

    it('enforces hand-capacity SAT checks on registration and somatic mask updates', async () => {
        const overloaded = makeActor('actor_overloaded', 1)
        overloaded.inventory.push({
            slotId: 'held_offhand',
            itemId: 'item_lantern',
            occupiesHands: 1,
        })

        const regFail = await sim.hunt(ActCst.REGISTER_ACTOR, {
            dat: overloaded,
        })
        expect(regFail.cstBit.idx).toBe('register-actor-err')
        expect(regFail.cstBit.dat.error).toContain(
            'SOMATIC_HAND_CAPACITY_EXCEEDED',
        )

        const valid = makeActor('actor_gamma', 2)
        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: valid })

        const maskFail = await sim.hunt(ActCst.UPDATE_SOMATIC_MASK, {
            idx: 'actor_gamma',
            dat: { availableArms: 0 },
        })
        expect(maskFail.cstBit.idx).toBe('update-somatic-mask-err')

        const maskOk = await sim.hunt(ActCst.UPDATE_SOMATIC_MASK, {
            idx: 'actor_gamma',
            dat: {
                availableArms: 1,
                bannedKineticVerbs: ['bimanual_lift', 'sprint'],
            },
        })
        expect(maskOk.cstBit.dat.ok).toBe(true)
        expect(maskOk.cstBit.dat.somatic.availableArms).toBe(1)
    })

    it('rejects mystery contracts that violate clue-lemma disjointness', async () => {
        const badContract = {
            topicId: 'topic_vault_key',
            summary: 'Missing vault key provenance',
            bannedAttenuationTokens: ['MasterKey', 'basement_safe'],
            permittedClueTokens: ['scratched_brass', 'masterkey'],
        }

        const check = validateClueLemmaDisjointness(badContract)
        expect(check.ok).toBe(false)
        expect(check.overlappingTokens).toEqual(['masterkey'])

        const res = await sim.hunt(ActCst.REGISTER_MYSTERY, {
            dat: badContract,
        })
        expect(res.cstBit.idx).toBe('register-mystery-err')
        expect(res.cstBit.dat.error).toContain(
            'CLUE_LEMMA_DISJOINTNESS_VIOLATION',
        )

        const goodRes = await sim.hunt(ActCst.REGISTER_MYSTERY, {
            dat: {
                topicId: 'topic_vault_key',
                summary: 'Missing vault key provenance',
                bannedAttenuationTokens: ['masterkey', 'basement_safe'],
                permittedClueTokens: ['scratched_brass', 'oil_smudge'],
            },
        })
        expect(goodRes.cstBit.dat.ok).toBe(true)
    })

    it('computes Banker rounding, hearsay decay (0.8^h), and correlation-aware noisy-OR merges', async () => {
        expect(bankersRound(2.5)).toBe(2)
        expect(bankersRound(3.5)).toBe(4)

        // 10000 -> hop 1: 8000 -> hop 2: 6400 -> hop 3: 5120
        expect(computeHearsayDecayedConfidenceBp(10000, 0)).toBe(10000)
        expect(computeHearsayDecayedConfidenceBp(10000, 1)).toBe(8000)
        expect(computeHearsayDecayedConfidenceBp(10000, 2)).toBe(6400)
        expect(computeHearsayDecayedConfidenceBp(10000, 3)).toBe(5120)

        // Independent noisy-OR: 1 - (1 - 0.5)(1 - 0.5) = 0.75 => 7500 bp
        expect(mergeNoisyOrConfidenceBp(5000, 5000, true)).toBe(7500)
        // Correlated duplicate source: max(5000, 5000) = 5000 bp
        expect(mergeNoisyOrConfidenceBp(5000, 5000, false)).toBe(5000)

        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: makeActor('actor_alpha') })

        // First hearsay report (hop 1 => 8000 bp)
        const first = await sim.hunt(ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: 'actor_alpha',
                topicId: 'topic_vault_key',
                proposition: 'Key was moved to the culvert',
                horizon: EpistemicHorizonEnum.RUMOR_ONLY,
                confidenceBp: 10000,
                sourceEventId: 'evt_001',
                sourceType: 'HEARSAY',
                hopCount: 1,
            },
        })
        expect(first.cstBit.dat.belief.confidenceBp).toBe(8000)

        // Duplicate source event should not inflate confidence
        const dup = await sim.hunt(ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: 'actor_alpha',
                topicId: 'topic_vault_key',
                proposition: 'Key was moved to the culvert',
                horizon: EpistemicHorizonEnum.RUMOR_ONLY,
                confidenceBp: 10000,
                sourceEventId: 'evt_001',
                sourceType: 'HEARSAY',
                hopCount: 1,
            },
        })
        expect(dup.cstBit.dat.belief.confidenceBp).toBe(8000)

        // Second independent hearsay report (hop 2 => 6400 bp)
        // Noisy-OR: 1 - (0.20 * 0.36) = 0.928 => 9280 bp
        const ind = await sim.hunt(ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: 'actor_alpha',
                topicId: 'topic_vault_key',
                proposition: 'Key was moved to the culvert',
                horizon: EpistemicHorizonEnum.PARTIAL_FACT,
                confidenceBp: 10000,
                sourceEventId: 'evt_002',
                sourceType: 'HEARSAY',
                hopCount: 2,
            },
        })
        expect(ind.cstBit.dat.belief.confidenceBp).toBe(9280)
        expect(ind.cstBit.dat.belief.contributingEventIds).toEqual([
            'evt_001',
            'evt_002',
        ])
    })

    it('supports manual showrunner horizon overrides and full cast purge', async () => {
        await sim.hunt(ActCst.REGISTER_ACTOR, { dat: makeActor('actor_alpha') })
        await sim.hunt(ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: 'actor_alpha',
                topicId: 'topic_vault_key',
                proposition: 'Direct witness of theft',
                horizon: EpistemicHorizonEnum.FACTUAL_WITNESS,
                confidenceBp: 10000,
                sourceEventId: 'evt_010',
                sourceType: 'DIRECT_PERCEPT',
                hopCount: 0,
            },
        })

        const overrideRes = await sim.hunt(ActCst.OVERRIDE_HORIZON, {
            dat: {
                holderId: 'actor_alpha',
                topicId: 'topic_vault_key',
                horizon: EpistemicHorizonEnum.TOTAL_IGNORANCE,
            },
        })
        expect(overrideRes.cstBit.dat.belief.horizon).toBe(
            EpistemicHorizonEnum.TOTAL_IGNORANCE,
        )
        expect(overrideRes.cstBit.dat.belief.confidenceBp).toBe(0)
        expect(overrideRes.cstBit.dat.belief.proposition).toBe('')

        await sim.hunt(ActCst.PURGE_CAST, {})
        const listAfterPurge = await sim.hunt(ActCst.LIST_ACTORS, {})
        expect(listAfterPurge.cstBit.lst).toEqual([])
        expect(computeCastSnapshotHash(new CastModel())).toMatch(
            /^[a-f0-9]{64}$/,
        )
    })
})
