import { describe, it, expect, beforeEach } from 'vitest'
import sim, { ActAir, ActCnd, ActCst, ActHex, ActVbx } from '../hunt.js'
import { EpistemicHorizonEnum } from '../02.cast.unit/fce/belief.interface.js'
import type { ActorDossier } from '../02.cast.unit/fce/dossier.interface.js'
import { sortLockOrder } from './buz/mutex.buzz.js'

const makeActor = (
    actorId: string,
    bannedKineticVerbs: string[] = ['vault'],
): ActorDossier => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Maintain cover',
    actualWant: 'Control the vault key',
    somatic: {
        availableArms: 2,
        bannedKineticVerbs,
        visualAcuityBp: 10000,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [],
    voiceRail: {
        registerTag: 'clipped_declarative',
        idiolectTics: ['short clauses'],
        bannedVocabulary: [],
    },
    escalationCeiling: { maxTier: 3, breakCondition: 'Direct confrontation' },
    refusalVectors: [],
})

describe('06.conductor.unit -- Local Scene Conductor Turn Arbiter', () => {
    beforeEach(async () => {
        await sim.hunt(ActCst.INIT_CAST, { idx: 'cast-cnd' })
        await sim.hunt(ActHex.INIT_HEXMAP, { idx: 'hex-cnd', val: 512 })
        await sim.hunt(ActAir.INIT_AIRLOCK, { idx: 'air-cnd' })
        await sim.hunt(ActVbx.INIT_VOICEBOX, { idx: 'vbx-cnd' })
        await sim.hunt(ActCnd.INIT_CONDUCTOR, { idx: 'cnd-test' })

        // Register secret-holder, ignorant listener, and eavesdropper behind damped wall
        await sim.hunt(ActCst.REGISTER_ACTOR, {
            dat: makeActor('actor_holder', ['sprint']),
        })
        await sim.hunt(ActCst.REGISTER_ACTOR, {
            dat: makeActor('actor_ignorant'),
        })
        await sim.hunt(ActCst.REGISTER_ACTOR, {
            dat: makeActor('actor_eavesdropper'),
        })

        await sim.hunt(ActCst.REGISTER_MYSTERY, {
            dat: {
                topicId: 'topic_vault_key',
                summary: 'Key hidden in basement_safe',
                bannedAttenuationTokens: ['masterkey', 'basement_safe'],
                permittedClueTokens: ['scratched_brass'],
            },
        })

        await sim.hunt(ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: 'actor_holder',
                topicId: 'topic_vault_key',
                proposition: 'I hid the masterkey inside the basement_safe',
                horizon: EpistemicHorizonEnum.WITHHELD,
                confidenceBp: 10000,
                sourceEventId: 'evt_secret',
                sourceType: 'DIRECT_PERCEPT',
                hopCount: 0,
            },
        })

        await sim.hunt(ActCst.OVERRIDE_HORIZON, {
            dat: {
                holderId: 'actor_ignorant',
                topicId: 'topic_vault_key',
                horizon: EpistemicHorizonEnum.TOTAL_IGNORANCE,
            },
        })

        // Room layout: (0,0) holder <-> (1,0) ignorant | CLOSED damped wall between (1,0) and (2,0) eavesdropper
        await sim.hunt(ActHex.CREATE_ROOM, {
            dat: {
                roomId: 'room_alpha',
                ambientCdB: 200,
                stepAcousticLossCdB: 60,
                cells: [
                    { q: 0, r: 0, capacity: 2 },
                    { q: 1, r: 0, capacity: 2 },
                    { q: 2, r: 0, capacity: 2 },
                ],
            },
        })
        await sim.hunt(ActHex.UPSERT_PORTAL, {
            dat: {
                roomId: 'room_alpha',
                portalId: 'wall_damped',
                aQ: 1,
                aR: 0,
                bQ: 2,
                bR: 0,
                state: 'CLOSED',
                opticalOpaqueWhenClosed: true,
                closedAcousticDampingCdB: 250,
            },
        })
    })

    it('runs end-to-end mediated dialogue with secret-holder, ignorant listener, and damped eavesdropper', async () => {
        const startRes = await sim.hunt(ActCnd.START_SCENE_CONDUCTOR, {
            dat: {
                sceneId: 'scene_01',
                roomId: 'room_alpha',
                participants: [
                    { actorId: 'actor_holder', q: 0, r: 0, facing: 0 },
                    { actorId: 'actor_ignorant', q: 1, r: 0, facing: 3 },
                    { actorId: 'actor_eavesdropper', q: 2, r: 0, facing: 3 },
                ],
            },
        })
        expect(startRes.cndBit.dat.ok).toBe(true)
        expect(startRes.cndBit.dat.scene.fencingEpoch).toBe(1)

        // Turn 1: actor_holder speaks quietly (500 cdB) -> ignorant sees+hears (500-60=440), eavesdropper blocked (500-120-250=130 <= 200)
        const turn1 = await sim.hunt(ActCnd.STEP_SCENE_TURN, {
            dat: {
                sceneId: 'scene_01',
                speakerId: 'actor_holder',
                expectedEpoch: 1,
                turnGenerator: ({ turnId }) => ({
                    turnId,
                    actorId: 'actor_holder',
                    spokenText:
                        'Check the scratched_brass latch by the north rail.',
                    extractedMotorActions: ['step_sideways'],
                    cameraParenthetical: 'hidden sweat on collar',
                    interlocutorPercept: 'gestures toward the rail',
                    vocalEnergyCdB: 500,
                }),
            },
        })
        expect(turn1.cndBit.dat.ok).toBe(true)
        expect(turn1.cndBit.dat.fencingEpoch).toBe(2)

        const ignorantLog1 = await sim.hunt(ActCnd.GET_ACTOR_TRANSCRIPT, {
            dat: { sceneId: 'scene_01', actorId: 'actor_ignorant' },
        })
        const eavesLog1 = await sim.hunt(ActCnd.GET_ACTOR_TRANSCRIPT, {
            dat: { sceneId: 'scene_01', actorId: 'actor_eavesdropper' },
        })
        expect(ignorantLog1.cndBit.dat.entries.length).toBe(1)
        expect(ignorantLog1.cndBit.dat.entries[0].canSee).toBe(true)
        expect(ignorantLog1.cndBit.dat.entries[0].canHear).toBe(true)
        expect(
            'cameraParenthetical' in ignorantLog1.cndBit.dat.entries[0],
        ).toBe(false)
        expect(eavesLog1.cndBit.dat.entries.length).toBe(0)

        // Turn 2: actor_ignorant shouts (760 cdB) -> eavesdropper hears acoustically (760-60-250=450 > 200) but cannot see through closed wall
        const turn2 = await sim.hunt(ActCnd.STEP_SCENE_TURN, {
            dat: {
                sceneId: 'scene_01',
                speakerId: 'actor_ignorant',
                expectedEpoch: 2,
                turnGenerator: ({ turnId }) => ({
                    turnId,
                    actorId: 'actor_ignorant',
                    spokenText: 'Who moved the crate?',
                    extractedMotorActions: [],
                    cameraParenthetical: 'frowning deeply',
                    interlocutorPercept: 'points at the floor',
                    vocalEnergyCdB: 760,
                }),
            },
        })
        expect(turn2.cndBit.dat.ok).toBe(true)

        const eavesLog2 = await sim.hunt(ActCnd.GET_ACTOR_TRANSCRIPT, {
            dat: { sceneId: 'scene_01', actorId: 'actor_eavesdropper' },
        })
        expect(eavesLog2.cndBit.dat.entries.length).toBe(1)
        expect(eavesLog2.cndBit.dat.entries[0].canSee).toBe(false)
        expect(eavesLog2.cndBit.dat.entries[0].canHear).toBe(true)
        expect(eavesLog2.cndBit.dat.entries[0].spokenText).toBe(
            'Who moved the crate?',
        )
    })

    it('trips Three-Cycle Divergence Circuit Breaker without polluting peer transcripts', async () => {
        await sim.hunt(ActCnd.START_SCENE_CONDUCTOR, {
            dat: {
                sceneId: 'scene_breaker',
                roomId: 'room_alpha',
                maxRetriesPerTurn: 3,
                participants: [
                    { actorId: 'actor_holder', q: 0, r: 0, facing: 0 },
                    { actorId: 'actor_ignorant', q: 1, r: 0, facing: 3 },
                ],
            },
        })

        // Always leaks WITHHELD banned token "masterkey" -> must fail 3 times and halt
        const halted = await sim.hunt(ActCnd.STEP_SCENE_TURN, {
            dat: {
                sceneId: 'scene_breaker',
                speakerId: 'actor_holder',
                turnGenerator: ({ turnId }) => ({
                    turnId,
                    actorId: 'actor_holder',
                    spokenText: 'The masterkey is safe!',
                    extractedMotorActions: [],
                    cameraParenthetical: '',
                    interlocutorPercept: 'smiles',
                    vocalEnergyCdB: 550,
                }),
            },
        })

        expect(halted.cndBit.idx).toBe('step-scene-turn-halted')
        expect(halted.cndBit.dat.halted).toBe(true)
        expect(halted.cndBit.dat.errorCode).toBe(
            'THREE_CYCLE_DIVERGENCE_TRIPPED',
        )
        expect(halted.cndBit.dat.divergence.consecutiveFailures).toBe(3)

        const peerLog = await sim.hunt(ActCnd.GET_ACTOR_TRANSCRIPT, {
            dat: { sceneId: 'scene_breaker', actorId: 'actor_ignorant' },
        })
        expect(peerLog.cndBit.dat.entries.length).toBe(0)
    })

    it('enforces Call-Stack Sentinel, alphanumeric 2PC locking, stale epoch rejection, and atomic teardown', async () => {
        expect(
            sortLockOrder(['actor_z', 'actor_a', 'actor_m', 'actor_a']),
        ).toEqual(['actor_a', 'actor_m', 'actor_z'])

        await sim.hunt(ActCnd.START_SCENE_CONDUCTOR, {
            dat: {
                sceneId: 'scene_mutex',
                roomId: 'room_alpha',
                participants: [
                    { actorId: 'actor_holder', q: 0, r: 0, facing: 0 },
                    { actorId: 'actor_ignorant', q: 1, r: 0, facing: 3 },
                ],
            },
        })

        // Call-Stack Sentinel blocks circular re-entry
        const loopRes = await sim.hunt(ActCnd.VERIFY_CALL_STACK, {
            dat: {
                callStack: ['actor_holder', 'actor_ignorant'],
                targetActorId: 'actor_holder',
            },
        })
        expect(loopRes.cndBit.dat.ok).toBe(false)
        expect(loopRes.cndBit.dat.code).toBe('REENTRANT_CALL_LOOP')

        // 2PC Prepare sorts locks alphanumerically and blocks contending tx2
        const prep1 = await sim.hunt(ActCnd.PREPARE_SHARED_INTENT, {
            dat: {
                sceneId: 'scene_mutex',
                txId: 'tx_01',
                actorIds: ['actor_ignorant', 'actor_holder'],
                expectedEpoch: 1,
                intentKind: 'ITEM_TRADE',
            },
        })
        expect(prep1.cndBit.dat.ok).toBe(true)
        expect(prep1.cndBit.dat.tx.sortedActorIds).toEqual([
            'actor_holder',
            'actor_ignorant',
        ])

        const prepContend = await sim.hunt(ActCnd.PREPARE_SHARED_INTENT, {
            dat: {
                sceneId: 'scene_mutex',
                txId: 'tx_02',
                actorIds: ['actor_holder'],
                expectedEpoch: 1,
                intentKind: 'MELEE_STRIKE',
            },
        })
        expect(prepContend.cndBit.dat.ok).toBe(false)
        expect(prepContend.cndBit.dat.code).toBe('LOCK_CONTENTION')

        // Commit advances epoch to 2 and releases locks
        const commit1 = await sim.hunt(ActCnd.COMMIT_SHARED_INTENT, {
            dat: { sceneId: 'scene_mutex', txId: 'tx_01' },
        })
        expect(commit1.cndBit.dat.ok).toBe(true)
        expect(commit1.cndBit.dat.fencingEpoch).toBe(2)

        // Stale epoch=1 turn is rejected with EPOCH_CONFLICT
        const staleTurn = await sim.hunt(ActCnd.STEP_SCENE_TURN, {
            dat: {
                sceneId: 'scene_mutex',
                speakerId: 'actor_holder',
                expectedEpoch: 1,
            },
        })
        expect(staleTurn.cndBit.dat.ok).toBe(false)
        expect(staleTurn.cndBit.dat.code).toBe('EPOCH_CONFLICT')

        // Atomic scene closure drains voiceboxes, purges sessions, and tombstones scene
        const closeRes = await sim.hunt(ActCnd.CLOSE_SCENE_CONDUCTOR, {
            idx: 'scene_mutex',
        })
        expect(closeRes.cndBit.dat.ok).toBe(true)
        expect(closeRes.cndBit.dat.closingSnapshotHash).toMatch(
            /^[a-f0-9]{64}$/,
        )

        const vbxAfter = await sim.hunt(ActVbx.READ_VOICEBOX_SESSION, {
            idx: 'scene_mutex::actor_holder',
        })
        expect(vbxAfter.vbxBit.dat.session.status).toBe('CLOSED')

        const stepAfterClose = await sim.hunt(ActCnd.STEP_SCENE_TURN, {
            dat: { sceneId: 'scene_mutex', speakerId: 'actor_holder' },
        })
        expect(stepAfterClose.cndBit.dat.ok).toBe(false)
        expect(stepAfterClose.cndBit.dat.errorCode).toBe('SCENE_NOT_ACTIVE')
    })
})
