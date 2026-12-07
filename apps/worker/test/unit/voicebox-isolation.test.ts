import { describe, it, expect, vi } from 'vitest'
import { SELF, env } from 'cloudflare:test'
import {
    EpistemicHorizonEnum,
    type ActorDossier,
} from '@camp_candor/006.focus/hunt'
import { EdgePersonaRegistry } from '../../src/voicebox/persona.resolver.js'
import { CharacterSessionBridge } from '../../src/voicebox/CharacterSessionBridge.js'
import type { FocusWorkerEnv } from '../../src/tools.custom.js'

const makeDossier = (actorId: string): ActorDossier => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Stay composed',
    actualWant: 'Protect hidden ledger',
    somatic: {
        availableArms: 2,
        bannedKineticVerbs: ['sprint'],
        visualAcuityBp: 10000,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [],
    voiceRail: {
        registerTag: actorId === 'actor_alpha' ? 'clipped' : 'inquisitive',
        idiolectTics: [],
        bannedVocabulary: [],
    },
    escalationCeiling: { maxTier: 3, breakCondition: 'Exposure' },
    refusalVectors: [],
})

const MYSTERIES = {
    topic_vault_key: {
        topicId: 'topic_vault_key',
        summary: 'Key hidden in basement_safe',
        bannedAttenuationTokens: ['masterkey', 'basement_safe'],
        permittedClueTokens: ['scratched_brass'],
    },
}

describe('Phase 10 -- Multi-Character Epistemic Isolation and Teardown Wipe (voicebox-isolation.test.ts)', () => {
    it('mediates two concurrent character voiceboxes through SceneArbiterDO with zero secret leakage and full deleteAll wipe', async () => {
        const sceneId = 'scene_p10_iso'
        const wipedSessions: string[] = []
        const seenPrompts: Record<string, string> = {}

        // Structural stub for @funtuantw/pi-agent-cf AgentSessionDO per Miniflare local test rules
        const stubAgentNamespace = {
            idFromName: (name: string) => name as any,
            get: (id: any) => ({
                fetch: vi.fn(
                    async (input: RequestInfo | URL, init?: RequestInit) => {
                        const url = String(input)
                        const sessionId = String(id)
                        if (url.endsWith('/teardown')) {
                            wipedSessions.push(sessionId)
                            return new Response(
                                JSON.stringify({
                                    ok: true,
                                    wiped: true,
                                    turnCount: 1,
                                    transcriptDigest: 'b'.repeat(64),
                                }),
                                {
                                    status: 200,
                                    headers: {
                                        'content-type': 'application/json',
                                    },
                                },
                            )
                        }
                        const body = JSON.parse(String(init?.body || '{}'))
                        seenPrompts[body.actorId] = String(
                            body.systemPrompt || '',
                        )
                        return new Response(
                            JSON.stringify({
                                toolStepsUsed: 1,
                                turn: {
                                    turnId: body.turnId,
                                    actorId: body.actorId,
                                    spokenText:
                                        body.actorId === 'actor_alpha'
                                            ? 'Look near the scratched_brass hinge.'
                                            : 'Nothing moved on this side.',
                                    extractedMotorActions: [],
                                    cameraParenthetical:
                                        'PRIVATE_SUBTEXT_NEVER_FOR_PEERS',
                                    interlocutorPercept: 'shifts weight',
                                    vocalEnergyCdB: 520,
                                },
                            }),
                            {
                                status: 200,
                                headers: { 'content-type': 'application/json' },
                            },
                        )
                    },
                ),
            }),
        }

        const startRes = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/start`,
            {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    roomId: 'room_alpha',
                    snapshotHash: 'h_root_iso',
                    ambientCdB: 200,
                    stepAcousticLossCdB: 60,
                    cells: [
                        { q: 0, r: 0, capacity: 2 },
                        { q: 1, r: 0, capacity: 2 },
                    ],
                    mysteries: MYSTERIES,
                    actors: [
                        {
                            dossier: makeDossier('actor_alpha'),
                            q: 0,
                            r: 0,
                            facing: 0,
                            beliefs: {
                                topic_vault_key: {
                                    holderId: 'actor_alpha',
                                    topicId: 'topic_vault_key',
                                    proposition:
                                        'Hid the masterkey inside basement_safe',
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
                            dossier: makeDossier('actor_beta'),
                            q: 1,
                            r: 0,
                            facing: 3,
                            beliefs: {},
                        },
                    ],
                }),
            },
        )
        expect(startRes.status).toBe(200)

        const registry = new EdgePersonaRegistry()
        const bridgeEnv: FocusWorkerEnv = {
            ...(env as unknown as FocusWorkerEnv),
            AGENT_SESSION: stubAgentNamespace as any,
        }
        const bridge = new CharacterSessionBridge(bridgeEnv, registry)

        // Turn 1: actor_alpha speaks through isolated voicebox -> commit to SceneArbiterDO
        const t1 = await bridge.invokeCharacterTurn({
            storySessionId: sceneId,
            sceneId,
            actorId: 'actor_alpha',
            turnId: 't_iso_1',
            stimulus: 'Begin.',
            fencingEpoch: 1,
            dossier: makeDossier('actor_alpha'),
            actorBeliefs: {
                topic_vault_key: {
                    holderId: 'actor_alpha',
                    topicId: 'topic_vault_key',
                    proposition: 'Hid the masterkey inside basement_safe',
                    horizon: EpistemicHorizonEnum.WITHHELD,
                    confidenceBp: 10000,
                    sourceEventId: 'evt_1',
                    contributingEventIds: ['evt_1'],
                    sourceType: 'DIRECT_PERCEPT',
                    hopCount: 0,
                },
            },
            mysteries: MYSTERIES,
            snapshotHash: 'h_root_iso',
        })
        expect(t1.ok).toBe(true)

        const c1 = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/step`,
            {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ expectedEpoch: 1, turn: t1.turn }),
            },
        )
        expect(c1.status).toBe(200)

        // Turn 2: actor_beta speaks through its own isolated voicebox -> zero secret leakage in prompt
        const t2 = await bridge.invokeCharacterTurn({
            storySessionId: sceneId,
            sceneId,
            actorId: 'actor_beta',
            turnId: 't_iso_2',
            stimulus: 'Respond.',
            fencingEpoch: 2,
            dossier: makeDossier('actor_beta'),
            actorBeliefs: {},
            mysteries: MYSTERIES,
            snapshotHash: 'h_root_iso',
        })
        expect(t2.ok).toBe(true)
        expect(seenPrompts.actor_beta).not.toContain('masterkey')
        expect(seenPrompts.actor_beta).not.toContain('basement_safe')

        const c2 = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/step`,
            {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ expectedEpoch: 2, turn: t2.turn }),
            },
        )
        expect(c2.status).toBe(200)

        // Verify actor_beta's scoped state never contains cameraParenthetical
        const betaState = (await (
            await SELF.fetch(
                `https://worker.local/api/scene/${sceneId}/state?actorId=actor_beta`,
            )
        ).json()) as any
        expect(betaState.transcript.length).toBe(1)
        expect(JSON.stringify(betaState.transcript[0])).not.toContain(
            'PRIVATE_SUBTEXT_NEVER_FOR_PEERS',
        )

        // Full drainage and deleteAll storage reclamation across both character voiceboxes + Arbiter
        const w1 = await bridge.drainAndWipeSession(`${sceneId}::actor_alpha`)
        const w2 = await bridge.drainAndWipeSession(`${sceneId}::actor_beta`)
        expect(w1.wiped).toBe(true)
        expect(w2.wiped).toBe(true)
        expect(wipedSessions.sort()).toEqual([
            `${sceneId}::actor_alpha`,
            `${sceneId}::actor_beta`,
        ])

        const td = await SELF.fetch(
            `https://worker.local/api/scene/${sceneId}/teardown`,
            {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ wipeStorage: true }),
            },
        )
        expect(td.status).toBe(200)
    })
})
