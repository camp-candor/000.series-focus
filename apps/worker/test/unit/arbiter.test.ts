import { describe, it, expect } from 'vitest'
import { env, runDurableObjectAlarm } from 'cloudflare:test'
import { packAxial } from '@camp_candor/006.focus/hunt'

const packEdgeKeyString = (cellA: number, cellB: number): string => {
    const a = BigInt(cellA >>> 0)
    const b = BigInt(cellB >>> 0)
    return (a < b ? (a << BigInt(32)) | b : (b << BigInt(32)) | a).toString()
}

const getArbiter = (sceneId: string) => {
    const ns = (env as any).SCENE_ARBITER as DurableObjectNamespace
    return ns.get(ns.idFromName(sceneId))
}

const post = (stub: DurableObjectStub, path: string, body: unknown) =>
    stub.fetch(`https://arbiter.internal${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })

const makeDossier = (actorId: string) => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Hold position',
    actualWant: 'Control exit',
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
    escalationCeiling: { maxTier: 3, breakCondition: 'Exposure' },
    refusalVectors: [],
})

describe('Phase 10 -- SceneArbiterDO Verification Suite (arbiter.test.ts)', () => {
    it('hydrates SQLite state, adjudicates crowding eviction without wall teleportation, and enforces 409 epoch fencing', async () => {
        const stub = getArbiter('scene_p10_arbiter')
        const cell1 = packAxial(1, 0)
        const cell2 = packAxial(2, 0)

        const gen = await post(stub, '/genesis', {
            sceneId: 'scene_p10_arbiter',
            roomId: 'room_alpha',
            snapshotHash: 'h_root_p10',
            cells: [
                { q: 0, r: 0, capacity: 1 },
                { q: 1, r: 0, capacity: 1 },
                { q: 2, r: 0, capacity: 1 },
            ],
            portals: [
                {
                    portalId: 'solid_east',
                    edgeKey: packEdgeKeyString(cell1, cell2),
                    cellA: cell1,
                    cellB: cell2,
                    state: 'LOCKED',
                    opticalOpaqueWhenClosed: true,
                    solidWall: true,
                    openAcousticDampingCdB: 0,
                    closedAcousticDampingCdB: 500,
                },
            ],
            actors: [
                { dossier: makeDossier('actor_a'), q: 0, r: 0, facing: 0 },
                { dossier: makeDossier('actor_b'), q: 1, r: 0, facing: 3 },
            ],
        })
        expect(gen.status).toBe(200)

        // Move actor_a into (1,0) -> must displace actor_b to connected (0,0), never across solid_east to (2,0)
        const moveRes = await post(stub, '/spatial/move', {
            actorId: 'actor_a',
            targetQ: 1,
            targetR: 0,
            expectedEpoch: 1,
        })
        const moveBody = (await moveRes.json()) as any
        expect(moveRes.status).toBe(200)
        expect(moveBody.displaced.actorId).toBe('actor_b')
        expect(moveBody.displaced.toCell).toBe(packAxial(0, 0))
        expect(moveBody.fencingEpoch).toBe(2)

        // Stale epoch=1 request fails closed with HTTP 409 Conflict
        const stale = await post(stub, '/spatial/move', {
            actorId: 'actor_a',
            targetQ: 0,
            targetR: 0,
            expectedEpoch: 1,
        })
        expect(stale.status).toBe(409)
    })

    it('reaps expired 2PC reservations via storage alarm without in-memory timers', async () => {
        const stub = getArbiter('scene_p10_alarm')
        await post(stub, '/genesis', {
            sceneId: 'scene_p10_alarm',
            roomId: 'room_alpha',
            cells: [{ q: 0, r: 0, capacity: 2 }],
            actors: [
                { dossier: makeDossier('actor_b'), q: 0, r: 0, facing: 0 },
                { dossier: makeDossier('actor_a'), q: 0, r: 0, facing: 3 },
            ],
        })

        const prep = await post(stub, '/tx/prepare', {
            txId: 'tx_p10_exp',
            actorIds: ['actor_b', 'actor_a'],
            expectedEpoch: 1,
            ttlMs: 15,
        })
        expect(prep.status).toBe(200)

        await new Promise((r) => setTimeout(r, 30))
        await runDurableObjectAlarm(stub)

        const state = (await (
            await stub.fetch('https://arbiter.internal/state')
        ).json()) as any
        expect(state.activeLocks).toEqual({})
    })
})
