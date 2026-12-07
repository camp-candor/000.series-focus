// apps/worker/test/unit/scene-ingress.phase9.test.ts
// Phase 9: Unified Worker ingress routing, hibernatable WS streaming,
// per-socket epistemic scrimming, epoch fencing, and scheduled reaper.
// V8 isolate portable, pure 7-bit ASCII.
import { describe, it, expect } from 'vitest'
import { SELF, env } from 'cloudflare:test'
import { EpistemicHorizonEnum, packAxial } from '@camp_candor/006.focus/hunt'
import { runScheduledSceneReaper } from '../../src/index.js'
import type { FocusWorkerEnv } from '../../src/tools.custom.js'

const packEdgeKeyString = (cellA: number, cellB: number): string => {
    const a = BigInt(cellA >>> 0)
    const b = BigInt(cellB >>> 0)
    return (a < b ? (a << BigInt(32)) | b : (b << BigInt(32)) | a).toString()
}

const makeActorDossier = (actorId: string) => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Stay calm',
    actualWant: 'Control secret',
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

const postApi = (path: string, body: unknown) =>
    SELF.fetch(`https://worker.local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })

describe('Phase 9 - Unified Worker Ingress Routing, Hibernatable WS and Scheduled Reaper', () => {
    it('preserves legacy /health route and executes full /api/scene/:sceneId HTTP lifecycle with 409 epoch fencing', async () => {
        const health = await SELF.fetch('https://worker.local/health')
        expect(health.status).toBe(200)

        const sceneId = 'scene_p9_http'
        const cell1 = packAxial(1, 0)
        const cell2 = packAxial(2, 0)

        const startRes = await postApi(`/api/scene/${sceneId}/start`, {
            roomId: 'room_alpha',
            snapshotHash: 'h_root_p9',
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
                    summary: 'Key in safe',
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
        expect(startRes.status).toBe(200)

        // Showrunner horizon override -> bumps epoch from 1 to 2
        const horRes = await postApi(`/api/scene/${sceneId}/horizon`, {
            holderId: 'actor_holder',
            topicId: 'topic_vault_key',
            horizon: EpistemicHorizonEnum.WITHHELD,
            proposition: 'Hid the masterkey',
            expectedEpoch: 1,
        })
        const horBody = (await horRes.json()) as any
        expect(horRes.status).toBe(200)
        expect(horBody.fencingEpoch).toBe(2)

        // Stale epoch=1 step must be rejected with HTTP 409 Conflict
        const staleStep = await postApi(`/api/scene/${sceneId}/step`, {
            expectedEpoch: 1,
            turn: {
                turnId: 't_stale',
                actorId: 'actor_holder',
                spokenText: 'Check the scratched_brass latch.',
                extractedMotorActions: [],
                cameraParenthetical: '',
                interlocutorPercept: 'gestures',
                vocalEnergyCdB: 500,
            },
        })
        expect(staleStep.status).toBe(409)

        // Valid epoch=2 step succeeds and bumps epoch to 3
        const okStep = await postApi(`/api/scene/${sceneId}/step`, {
            expectedEpoch: 2,
            turn: {
                turnId: 't_ok',
                actorId: 'actor_holder',
                spokenText: 'Check the scratched_brass latch.',
                extractedMotorActions: [],
                cameraParenthetical: 'PRIVATE_CAMERA_PULSE',
                interlocutorPercept: 'gestures at rail',
                vocalEnergyCdB: 500,
            },
        })
        expect(okStep.status).toBe(200)

        // Epistemically scoped GET /state
        const igState = (await (
            await SELF.fetch(
                `https://worker.local/api/scene/${sceneId}/state?actorId=actor_ignorant`,
            )
        ).json()) as any
        const evState = (await (
            await SELF.fetch(
                `https://worker.local/api/scene/${sceneId}/state?actorId=actor_eavesdropper`,
            )
        ).json()) as any
        expect(igState.transcript.length).toBe(1)
        expect('cameraParenthetical' in igState.transcript[0]).toBe(false)
        expect(evState.transcript.length).toBe(0)

        // Teardown
        const tdRes = await postApi(`/api/scene/${sceneId}/teardown`, {
            wipeStorage: true,
        })
        expect(tdRes.status).toBe(200)
    })

    it('enforces 426 on non-WS requests and delivers per-socket epistemically scrimmed broadcasts over Hibernatable WS', async () => {
        const sceneId = 'scene_p9_ws'
        const noUpgrade = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/ws`,
        )
        expect(noUpgrade.status).toBe(426)

        await postApi(`/api/scene/${sceneId}/start`, {
            roomId: 'room_alpha',
            ambientCdB: 200,
            stepAcousticLossCdB: 60,
            cells: [
                { q: 0, r: 0, capacity: 2 },
                { q: 1, r: 0, capacity: 2 },
            ],
            actors: [
                {
                    dossier: makeActorDossier('actor_alpha'),
                    q: 0,
                    r: 0,
                    facing: 0,
                },
                {
                    dossier: makeActorDossier('actor_beta'),
                    q: 1,
                    r: 0,
                    facing: 3,
                },
            ],
        })

        const gmResp = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/ws?role=GM_ROOT&clientId=gm_1`,
            { headers: { Upgrade: 'websocket' } },
        )
        const actorResp = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/ws?role=ACTOR_VIEW&actorId=actor_beta&clientId=act_1`,
            { headers: { Upgrade: 'websocket' } },
        )
        expect(gmResp.status).toBe(101)
        expect(actorResp.status).toBe(101)

        const gmWs = gmResp.webSocket!
        const actorWs = actorResp.webSocket!
        gmWs.accept()
        actorWs.accept()

        const gmMessages: any[] = []
        const actorMessages: any[] = []
        gmWs.addEventListener('message', (ev) =>
            gmMessages.push(JSON.parse(String(ev.data))),
        )
        actorWs.addEventListener('message', (ev) =>
            actorMessages.push(JSON.parse(String(ev.data))),
        )

        await postApi(`/api/scene/${sceneId}/step`, {
            expectedEpoch: 1,
            turn: {
                turnId: 't_ws_1',
                actorId: 'actor_alpha',
                spokenText: 'Step back from the grate.',
                extractedMotorActions: [],
                cameraParenthetical: 'SECRET_DIRECTOR_SUBTEXT',
                interlocutorPercept: 'raises hand',
                vocalEnergyCdB: 550,
            },
        })

        await new Promise((r) => setTimeout(r, 30))

        expect(gmMessages.length).toBeGreaterThanOrEqual(1)
        expect(gmMessages[0].gmTurn.cameraParenthetical).toBe(
            'SECRET_DIRECTOR_SUBTEXT',
        )

        expect(actorMessages.length).toBeGreaterThanOrEqual(1)
        expect(actorMessages[0].scope).toBe('ACTOR_VIEW')
        expect(JSON.stringify(actorMessages[0])).not.toContain(
            'SECRET_DIRECTOR_SUBTEXT',
        )

        gmWs.close()
        actorWs.close()
    })

    it('reaps expired scenes and wipes SQLite storage via runScheduledSceneReaper', async () => {
        const sceneId = 'scene_p9_reap'
        await postApi(`/api/scene/${sceneId}/start`, {
            roomId: 'room_alpha',
            idleTtlMs: 10,
            cells: [{ q: 0, r: 0, capacity: 2 }],
            actors: [
                {
                    dossier: makeActorDossier('actor_alpha'),
                    q: 0,
                    r: 0,
                    facing: 0,
                },
            ],
        })

        const reapResult = await runScheduledSceneReaper(
            env as unknown as FocusWorkerEnv,
            Date.now() + 60_000,
        )
        expect(reapResult.sweptScenes).toContain(sceneId)

        const stateAfter = (await (
            await SELF.fetch(`https://worker.local/api/scene/${sceneId}/state`)
        ).json()) as any
        expect(stateAfter.initialized).toBe(false)
    })
})
