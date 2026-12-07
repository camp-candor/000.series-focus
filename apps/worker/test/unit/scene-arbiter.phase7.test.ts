import { describe, it, expect } from 'vitest'
import { env, runDurableObjectAlarm } from 'cloudflare:test'
import { EpistemicHorizonEnum, packAxial } from '@camp_candor/006.focus/hunt'

const packEdgeKeyString = (cellA: number, cellB: number): string => {
    const a = BigInt(cellA >>> 0)
    const b = BigInt(cellB >>> 0)
    return (a < b ? (a << BigInt(32)) | b : (b << BigInt(32)) | a).toString()
}

const getArbiterStub = (sceneId: string) => {
    const ns = (env as any).SCENE_ARBITER as DurableObjectNamespace
    return ns.get(ns.idFromName(sceneId))
}

const postJson = (stub: DurableObjectStub, path: string, body: unknown) =>
    stub.fetch(`https://arbiter.internal${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })

const makeActorDossier = (actorId: string) => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Stay calm',
    actualWant: 'Protect secret',
    somatic: {
        availableArms: 2,
        bannedKineticVerbs: ['sprint'],
        visualAcuityBp: 10000,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [],
    voiceRail: {
        registerTag: 'clipped',
        idiolectTics: [],
        bannedVocabulary: [],
    },
    escalationCeiling: { maxTier: 3, breakCondition: 'Confrontation' },
    refusalVectors: [],
})

describe('Phase 7 - SceneArbiterDO SQLite Migration and In-Process Arbitration', () => {
    it('hydrates genesis state, enforces 409 epoch fencing, and executes in-process hexmap moves', async () => {
        const stub = getArbiterStub('scene_p7_move')
        const genesis = await postJson(stub, '/genesis', {
            sceneId: 'scene_p7_move',
            roomId: 'room_alpha',
            snapshotHash: 'h_root_p7',
            cells: [
                { q: 0, r: 0, capacity: 1 },
                { q: 1, r: 0, capacity: 1 },
            ],
            actors: [
                { dossier: makeActorDossier('actor_a'), q: 0, r: 0, facing: 0 },
                { dossier: makeActorDossier('actor_b'), q: 1, r: 0, facing: 3 },
            ],
        })
        expect(genesis.status).toBe(200)

        // Move actor_a onto (1,0) -> displaces actor_b into (0,0) and bumps epoch to 2
        const moveRes = await postJson(stub, '/spatial/move', {
            actorId: 'actor_a',
            targetQ: 1,
            targetR: 0,
            expectedEpoch: 1,
        })
        const moveBody = (await moveRes.json()) as any
        expect(moveRes.status).toBe(200)
        expect(moveBody.ok).toBe(true)
        expect(moveBody.displaced.actorId).toBe('actor_b')
        expect(moveBody.fencingEpoch).toBe(2)

        // Stale epoch=1 move must be rejected with HTTP 409 Conflict
        const staleRes = await postJson(stub, '/spatial/move', {
            actorId: 'actor_a',
            targetQ: 0,
            targetR: 0,
            expectedEpoch: 1,
        })
        expect(staleRes.status).toBe(409)
    })

    it('runs in-process airlock linting, damped-wall witness sweeps, and scoped actor state views', async () => {
        const stub = getArbiterStub('scene_p7_airlock')
        const cell1 = packAxial(1, 0)
        const cell2 = packAxial(2, 0)

        await postJson(stub, '/genesis', {
            sceneId: 'scene_p7_airlock',
            roomId: 'room_alpha',
            snapshotHash: 'h_root_air',
            ambientCdB: 200,
            stepAcousticLossCdB: 60,
            cells: [
                { q: 0, r: 0, capacity: 2 },
                { q: 1, r: 0, capacity: 2 },
                { q: 2, r: 0, capacity: 2 },
            ],
            portals: [
                {
                    portalId: 'wall_damped',
                    edgeKey: packEdgeKeyString(cell1, cell2),
                    cellA: cell1,
                    cellB: cell2,
                    state: 'CLOSED',
                    opticalOpaqueWhenClosed: true,
                    solidWall: false,
                    openAcousticDampingCdB: 0,
                    closedAcousticDampingCdB: 250,
                },
            ],
            mysteries: {
                topic_vault_key: {
                    topicId: 'topic_vault_key',
                    summary: 'Key hidden in safe',
                    bannedAttenuationTokens: ['masterkey'],
                    permittedClueTokens: ['scratched_brass'],
                },
            },
            actors: [
                {
                    dossier: makeActorDossier('actor_holder'),
                    q: 0,
                    r: 0,
                    facing: 0,
                    beliefs: {
                        topic_vault_key: {
                            holderId: 'actor_holder',
                            topicId: 'topic_vault_key',
                            proposition: 'Hid the masterkey',
                            horizon: EpistemicHorizonEnum.WITHHELD,
                            confidenceBp: 10000,
                            sourceEventId: 'evt_1',
                            contributingEventIds: ['evt_1'],
                            sourceType: 'DIRECT_PERCEPT',
                            hopCount: 0,
                        },
                    },
                },
                {
                    dossier: makeActorDossier('actor_ignorant'),
                    q: 1,
                    r: 0,
                    facing: 3,
                },
                {
                    dossier: makeActorDossier('actor_eavesdropper'),
                    q: 2,
                    r: 0,
                    facing: 3,
                },
            ],
        })

        // Leaking WITHHELD token fails closed with HTTP 422
        const leaky = await postJson(stub, '/turn/commit', {
            expectedEpoch: 1,
            turn: {
                turnId: 't_bad',
                actorId: 'actor_holder',
                spokenText: 'The masterkey is safe.',
                extractedMotorActions: [],
                cameraParenthetical: '',
                interlocutorPercept: 'nods',
                vocalEnergyCdB: 500,
            },
        })
        expect(leaky.status).toBe(422)

        // Clean quiet turn reaches actor_ignorant (no cameraParenthetical) and is blocked for eavesdropper
        const clean = await postJson(stub, '/turn/commit', {
            expectedEpoch: 1,
            turn: {
                turnId: 't_ok',
                actorId: 'actor_holder',
                spokenText: 'Check the scratched_brass latch.',
                extractedMotorActions: [],
                cameraParenthetical: 'PRIVATE_CAMERA_TELL',
                interlocutorPercept: 'points at rail',
                vocalEnergyCdB: 500,
            },
        })
        expect(clean.status).toBe(200)

        const ignorantState = (await (
            await stub.fetch(
                'https://arbiter.internal/state?actorId=actor_ignorant',
            )
        ).json()) as any
        const eavesState = (await (
            await stub.fetch(
                'https://arbiter.internal/state?actorId=actor_eavesdropper',
            )
        ).json()) as any

        expect(ignorantState.transcript.length).toBe(1)
        expect('cameraParenthetical' in ignorantState.transcript[0]).toBe(false)
        expect(eavesState.transcript.length).toBe(0)
    })

    it('reaps expired 2PC reservations via Durable Object alarm and wipes SQLite on teardown', async () => {
        const stub = getArbiterStub('scene_p7_alarm')
        await postJson(stub, '/genesis', {
            sceneId: 'scene_p7_alarm',
            roomId: 'room_alpha',
            cells: [{ q: 0, r: 0, capacity: 2 }],
            actors: [
                { dossier: makeActorDossier('actor_b'), q: 0, r: 0, facing: 0 },
                { dossier: makeActorDossier('actor_a'), q: 0, r: 0, facing: 3 },
            ],
        })

        // Prepare 2PC reservation with very short 15ms TTL
        const prep = await postJson(stub, '/tx/prepare', {
            txId: 'tx_expire',
            actorIds: ['actor_b', 'actor_a'],
            expectedEpoch: 1,
            ttlMs: 15,
        })
        const prepBody = (await prep.json()) as any
        expect(prep.status).toBe(200)
        expect(prepBody.tx.sortedActorIds).toEqual(['actor_a', 'actor_b'])

        // Wait past TTL and trigger DO alarm watchdog
        await new Promise((r) => setTimeout(r, 30))
        await runDurableObjectAlarm(stub)

        const stateAfterAlarm = (await (
            await stub.fetch('https://arbiter.internal/state')
        ).json()) as any
        expect(stateAfterAlarm.activeLocks).toEqual({})

        // Teardown with wipeStorage=true clears SQLite state cleanly
        const wipeRes = await postJson(stub, '/teardown', { wipeStorage: true })
        expect(wipeRes.status).toBe(200)

        const stateAfterWipe = (await (
            await stub.fetch('https://arbiter.internal/state')
        ).json()) as any
        expect(stateAfterWipe.initialized).toBe(false)
    })
})
