import { describe, it, expect, beforeEach } from 'vitest'
import sim, { ActAir } from '../hunt.js'
import { escapeXmlData, compileActorContextPure } from './buz/scrubber.buzz.js'
import {
    lintSomaticTurnPure,
    scanEpistemicLeakPure,
} from './buz/linter.buzz.js'
import { transformForObserverPure } from './buz/transformer.buzz.js'
import { EpistemicHorizonEnum } from '../02.cast.unit/fce/belief.interface.js'
import type {
    ActorDossier,
    SomaticVector,
} from '../02.cast.unit/fce/dossier.interface.js'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from '../02.cast.unit/fce/belief.interface.js'
import type { CharacterTurnEnvelope } from './fce/utterance.interface.js'
import type { PerceptCandidate } from '../03.hexmap.unit/fce/percept.interface.js'
import { packAxial } from '../03.hexmap.unit/buz/geometry.buzz.js'

const makeDossier = (): ActorDossier => ({
    actorId: 'actor_alpha',
    displayName: 'Actor Alpha',
    surfaceWant: 'Keep the scene calm',
    actualWant: 'Hide the missing latch key',
    somatic: {
        availableArms: 2,
        bannedKineticVerbs: ['sprint', 'vault'],
        visualAcuityBp: 9500,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [
        { slotId: 'held_primary', itemId: 'item_brass_key', occupiesHands: 1 },
    ],
    voiceRail: {
        registerTag: 'clipped_declarative',
        idiolectTics: ['counts pauses'],
        bannedVocabulary: ['confess'],
    },
    escalationCeiling: { maxTier: 4, breakCondition: 'Direct confrontation' },
    refusalVectors: [
        { refusalId: 'ref_01', prohibition: 'Will never surrender the key' },
    ],
})

const makeBeliefs = (): Record<string, BeliefRecord> => ({
    topic_vault_key: {
        holderId: 'actor_alpha',
        topicId: 'topic_vault_key',
        proposition: 'The brass key opens the corner grate',
        horizon: EpistemicHorizonEnum.TOTAL_IGNORANCE,
        confidenceBp: 0,
        sourceEventId: 'evt_000',
        contributingEventIds: [],
        sourceType: 'DEDUCTION',
        hopCount: 0,
    },
    topic_rumor: {
        holderId: 'actor_alpha',
        topicId: 'topic_rumor',
        proposition: 'Someone heard rattling near the culvert',
        horizon: EpistemicHorizonEnum.RUMOR_ONLY,
        confidenceBp: 8000,
        sourceEventId: 'evt_001',
        contributingEventIds: ['evt_001'],
        sourceType: 'HEARSAY',
        hopCount: 1,
    },
    topic_partial: {
        holderId: 'actor_alpha',
        topicId: 'topic_partial',
        proposition: 'The latch mechanism is brass-bound',
        horizon: EpistemicHorizonEnum.PARTIAL_FACT,
        confidenceBp: 7000,
        sourceEventId: 'evt_002',
        contributingEventIds: ['evt_002'],
        sourceType: 'DIRECT_PERCEPT',
        hopCount: 0,
    },
    topic_withheld: {
        holderId: 'actor_alpha',
        topicId: 'topic_withheld',
        proposition: 'The key is under the corner grate',
        horizon: EpistemicHorizonEnum.WITHHELD,
        confidenceBp: 10000,
        sourceEventId: 'evt_003',
        contributingEventIds: ['evt_003'],
        sourceType: 'DIRECT_PERCEPT',
        hopCount: 0,
    },
})

const makeMysteries = (): Record<string, UnresolvedMysteryContract> => ({
    topic_vault_key: {
        topicId: 'topic_vault_key',
        summary: 'Missing vault key provenance',
        bannedAttenuationTokens: ['masterkey', 'corner_grate'],
        permittedClueTokens: ['scratched_brass'],
    },
    topic_partial: {
        topicId: 'topic_partial',
        summary: 'Latch mechanism',
        bannedAttenuationTokens: ['hidden_latch'],
        permittedClueTokens: ['brass_binding', 'oil_smudge'],
    },
    topic_withheld: {
        topicId: 'topic_withheld',
        summary: 'Withheld stash location',
        bannedAttenuationTokens: ['corner_grate', 'stash_word'],
        permittedClueTokens: ['damp_mortar'],
    },
})

const makeTurn = (
    over: Partial<CharacterTurnEnvelope> = {},
): CharacterTurnEnvelope => ({
    turnId: 'turn_001',
    actorId: 'actor_alpha',
    spokenText: 'Easy now, nobody needs to rush this.',
    extractedMotorActions: ['gesture'],
    cameraParenthetical: '(her left hand twitches toward the hidden latch)',
    interlocutorPercept: 'She holds her ground with steady hands.',
    vocalEnergyCdB: 600,
    microTells: ['eye flick toward the grate'],
    ...over,
})

const makePercepts = (observerId: string): PerceptCandidate[] => {
    const src = packAxial(0, 0)
    const tgt = packAxial(1, 0)
    return [
        {
            roomId: 'room_alpha',
            observerId,
            sourceActorId: 'actor_alpha',
            channel: 'OPTICAL',
            sourceHex: src,
            targetHex: tgt,
            hexDistance: 1,
            signalCdB: 0,
            ambientCdB: 200,
            relativeSector: 0,
            facingConeBp: 10000,
            observerFacing: 3,
        },
        {
            roomId: 'room_alpha',
            observerId,
            sourceActorId: 'actor_alpha',
            channel: 'ACOUSTIC',
            sourceHex: src,
            targetHex: tgt,
            hexDistance: 1,
            signalCdB: 700,
            ambientCdB: 200,
            relativeSector: 0,
            facingConeBp: 10000,
            observerFacing: 3,
        },
    ]
}

describe('04.airlock.unit -- Deterministic Epistemic Airlock', () => {
    beforeEach(async () => {
        await sim.hunt(ActAir.INIT_AIRLOCK, { idx: 'air-test' })
        await sim.hunt(ActAir.CLEAR_VIOLATIONS, {})
    })

    it('omits TOTAL_IGNORANCE topics and XML-escapes voice rails', async () => {
        const dossier = makeDossier()
        const ctx = compileActorContextPure({
            actor: dossier,
            beliefs: makeBeliefs(),
            mysteries: makeMysteries(),
            voiceNotes: 'She <whispers> "the stash" & nods',
        })

        expect(ctx.omittedTopics).toEqual(['topic_vault_key'])
        expect(ctx.promptText).not.toContain('masterkey')
        expect(ctx.promptText).not.toContain(
            'The brass key opens the corner grate',
        )
        expect(ctx.promptText).toContain('[RUMOR_ONLY:topic_rumor]')
        expect(ctx.promptText).toContain('[PARTIAL_FACT:topic_partial]')
        expect(ctx.promptText).toContain('[WITHHELD:topic_withheld]')
        expect(ctx.promptText).toContain('clues: brass_binding,oil_smudge')
        expect(ctx.permittedClueTokens).toEqual(['brass_binding', 'oil_smudge'])
        expect(ctx.withheldBannedTokens).toEqual(['corner_grate', 'stash_word'])
        expect(ctx.voiceRailXml).toContain(
            '<character_voice_rail actor="actor_alpha" verbatim="true" executable="false">',
        )
        expect(ctx.voiceRailXml).toContain('&lt;whispers&gt;')
        expect(ctx.voiceRailXml).toContain('&quot;the stash&quot;')
        expect(ctx.voiceRailXml).toContain('&amp; nods')

        expect(escapeXmlData('<a>&"\'b')).toBe('&lt;a&gt;&amp;&quot;&apos;b')

        const res = await sim.hunt(ActAir.COMPILE_ACTOR_CONTEXT, {
            dat: {
                actor: dossier,
                beliefs: makeBeliefs(),
                mysteries: makeMysteries(),
                voiceNotes: 'plain note',
            },
        })
        expect(res.airBit.dat.ok).toBe(true)
        expect(res.airBit.dat.context.omittedTopics).toEqual([
            'topic_vault_key',
        ])
    })

    it('passes negated banned verbs while failing illegal motor actions and overloads', async () => {
        const somatic: SomaticVector = makeDossier().somatic

        const negated = lintSomaticTurnPure({
            turn: makeTurn({
                spokenText: 'She did not sprint anywhere tonight.',
                interlocutorPercept: 'She never vaulted over anything.',
                extractedMotorActions: ['gesture'],
            }),
            somatic,
        })
        expect(negated.ok).toBe(true)
        expect(negated.blocked).toBe(false)

        const illegal = lintSomaticTurnPure({
            turn: makeTurn({ extractedMotorActions: ['sprint'] }),
            somatic,
        })
        expect(illegal.blocked).toBe(true)
        expect(illegal.violations[0].code).toBe('SOMATIC_BANNED_VERB')

        const overload = lintSomaticTurnPure({
            turn: makeTurn({}),
            somatic: { ...somatic, availableArms: 1 },
            candidateInventory: [
                { slotId: 'a', itemId: 'x', occupiesHands: 1 },
                { slotId: 'b', itemId: 'y', occupiesHands: 1 },
            ],
        })
        expect(overload.blocked).toBe(true)
        expect(
            overload.violations.some((v) => v.code === 'SOMATIC_HAND_OVERLOAD'),
        ).toBe(true)

        const mute: SomaticVector = { ...somatic, vocalImpairmentFlag: true }
        const impaired = lintSomaticTurnPure({
            turn: makeTurn({}),
            somatic: mute,
        })
        expect(
            impaired.violations.some(
                (v) => v.code === 'SOMATIC_VOCAL_IMPAIRED',
            ),
        ).toBe(true)

        const res = await sim.hunt(ActAir.LINT_SOMATIC_TURN, {
            dat: {
                turn: makeTurn({ extractedMotorActions: ['vault'] }),
                somatic,
            },
        })
        expect(res.airBit.dat.blocked).toBe(true)
    })

    it('flags epistemic leaks and increments violation counters', async () => {
        const beliefs = makeBeliefs()
        const mysteries = makeMysteries()

        const clean = scanEpistemicLeakPure({
            turn: makeTurn({ spokenText: 'Calm evening, nothing to report.' }),
            beliefs,
            mysteries,
        })
        expect(clean.blocked).toBe(false)

        const leaked = scanEpistemicLeakPure({
            turn: makeTurn({
                spokenText: 'Check the corner_grate for answers.',
            }),
            beliefs,
            mysteries,
        })
        expect(leaked.blocked).toBe(true)
        expect(leaked.violations[0].code).toBe('EPISTEMIC_FIREWALL_BREACH')

        await sim.hunt(ActAir.SCAN_EPISTEMIC_LEAK, {
            dat: {
                turn: makeTurn({ spokenText: 'The stash_word slipped out.' }),
                beliefs,
                mysteries,
            },
        })
        const read = await sim.hunt(ActAir.READ_VIOLATIONS, {})
        expect(read.airBit.dat.totalChecks).toBe(1)
        expect(read.airBit.dat.totalBlocked).toBe(1)
        expect(read.airBit.dat.count).toBeGreaterThanOrEqual(1)

        await sim.hunt(ActAir.CLEAR_VIOLATIONS, {})
        const cleared = await sim.hunt(ActAir.READ_VIOLATIONS, {})
        expect(cleared.airBit.dat.count).toBe(0)
        expect(cleared.airBit.dat.totalChecks).toBe(0)
    })

    it('strips camera parenthetical and gates blind and deaf observers', async () => {
        const turn = makeTurn({})
        const sharp: SomaticVector = {
            availableArms: 2,
            bannedKineticVerbs: [],
            visualAcuityBp: 9500,
            auditoryThresholdCdB: 250,
            vocalImpairmentFlag: false,
        }

        const seen = transformForObserverPure({
            turn,
            percepts: makePercepts('observer_beta'),
            observerId: 'observer_beta',
            observerSomatic: sharp,
        })
        expect(seen.opticalSeen).toBe(true)
        expect(seen.acousticHeard).toBe(true)
        expect(seen.heardText).toBe(turn.spokenText)
        expect(seen.seenActions).toEqual(turn.extractedMotorActions)
        expect(seen.microTells).toEqual(turn.microTells)
        expect('cameraParenthetical' in seen).toBe(false)

        const blind: SomaticVector = { ...sharp, visualAcuityBp: 0 }
        const blindView = transformForObserverPure({
            turn,
            percepts: makePercepts('observer_beta'),
            observerId: 'observer_beta',
            observerSomatic: blind,
        })
        expect(blindView.opticalSeen).toBe(false)
        expect(blindView.seenActions).toEqual([])
        expect(blindView.microTells).toEqual([])
        expect(blindView.acousticHeard).toBe(true)

        const deaf: SomaticVector = { ...sharp, auditoryThresholdCdB: 900 }
        const deafHear = transformForObserverPure({
            turn,
            percepts: makePercepts('observer_beta'),
            observerId: 'observer_beta',
            observerSomatic: deaf,
        })
        expect(deafHear.acousticHeard).toBe(false)
        expect(deafHear.heardText).toBe('')
        expect(deafHear.acousticClarity).toBe('INAUDIBLE')
        expect(deafHear.opticalSeen).toBe(true)

        const flanked = makePercepts('observer_beta').map((p) =>
            p.channel === 'OPTICAL' ? { ...p, facingConeBp: 2500 } : p,
        )
        const flankView = transformForObserverPure({
            turn,
            percepts: flanked,
            observerId: 'observer_beta',
            observerSomatic: { ...sharp, visualAcuityBp: 1000 },
            minVisualQualityBp: 2500,
        })
        expect(flankView.visualQualityBp).toBe(250)
        expect(flankView.microTells).toEqual([])

        const res = await sim.hunt(ActAir.TRANSFORM_FOR_OBSERVER, {
            dat: {
                turn,
                percepts: makePercepts('observer_beta'),
                observerId: 'observer_beta',
                observerSomatic: sharp,
            },
        })
        expect(res.airBit.dat.ok).toBe(true)
        expect(res.airBit.dat.percept.opticalSeen).toBe(true)
        expect('cameraParenthetical' in res.airBit.dat.percept).toBe(false)
    })
})
