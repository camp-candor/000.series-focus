// apps/worker/test/unit/voicebox-edge.phase8.test.ts
// Phase 8: Per-session character voicebox edge integration tests.
// V8 isolate portable, pure 7-bit ASCII.
import { describe, it, expect, vi } from 'vitest'
import { env } from 'cloudflare:test'
import {
    EpistemicHorizonEnum,
    type ActorDossier,
    type BeliefRecord,
} from '@camp_candor/006.focus/hunt'
import {
    EdgePersonaRegistry,
    createSessionPersonaResolver,
    createSessionToolsResolver,
} from '../../src/voicebox/persona.resolver.js'
import { CharacterSessionBridge } from '../../src/voicebox/CharacterSessionBridge.js'
import {
    InspectVisibleHexesParams,
    ProposeHexMoveParams,
    ProposeObjectInteractionParams,
    EmitDialogueTurnParams,
    createActorScopedHexmapTools,
    customTools,
    type FocusWorkerEnv,
} from '../../src/tools.custom.js'

const makeDossier = (actorId: string): ActorDossier => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Stay calm',
    actualWant: 'Protect hidden objective',
    somatic: {
        availableArms: 2,
        bannedKineticVerbs: ['sprint'],
        visualAcuityBp: 10000,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [],
    voiceRail: {
        registerTag:
            actorId === 'actor_alpha' ? 'clipped_declarative' : 'hesitant',
        idiolectTics: [
            actorId === 'actor_alpha' ? 'short clauses' : 'asks questions',
        ],
        bannedVocabulary: [],
    },
    escalationCeiling: { maxTier: 3, breakCondition: 'Direct threat' },
    refusalVectors: [],
})

const makeBeliefs = (
    holderId: string,
    proposition: string,
): Record<string, BeliefRecord> => ({
    topic_vault_key: {
        holderId,
        topicId: 'topic_vault_key',
        proposition,
        horizon: EpistemicHorizonEnum.WITHHELD,
        confidenceBp: 10000,
        sourceEventId: 'evt_1',
        contributingEventIds: ['evt_1'],
        sourceType: 'DIRECT_PERCEPT',
        hopCount: 0,
    },
})

const MYSTERIES = {
    topic_vault_key: {
        topicId: 'topic_vault_key',
        summary: 'Key hidden in basement_safe',
        bannedAttenuationTokens: ['masterkey', 'basement_safe'],
        permittedClueTokens: ['scratched_brass'],
    },
}

describe('Phase 8 - Per-Session Character Voicebox Edge Integration', () => {
    it('isolates per-session persona prompts and actor-scoped tool palettes via EdgePersonaRegistry', () => {
        const registry = new EdgePersonaRegistry()
        registry.register({
            storySessionId: 'story_01',
            sceneId: 'scene_01',
            actorId: 'actor_alpha',
            dossier: makeDossier('actor_alpha'),
            actorBeliefs: makeBeliefs(
                'actor_alpha',
                'Witnessed key inside safe',
            ),
            mysteries: MYSTERIES,
            snapshotHash: 'h_root_p8',
            fencingEpoch: 1,
        })
        registry.register({
            storySessionId: 'story_01',
            sceneId: 'scene_01',
            actorId: 'actor_beta',
            dossier: makeDossier('actor_beta'),
            actorBeliefs: {},
            mysteries: MYSTERIES,
            snapshotHash: 'h_root_p8',
            fencingEpoch: 1,
        })

        const resolvePersona = createSessionPersonaResolver(registry)
        const resolveTools = createSessionToolsResolver(registry)
        const workerEnv = env as unknown as FocusWorkerEnv

        const promptA = resolvePersona('story_01::actor_alpha', workerEnv)
        const promptB = resolvePersona('story_01::actor_beta', workerEnv)
        expect(promptA).toContain('actor_alpha')
        expect(promptA).toContain('[WITHHELD:topic_vault_key]')
        expect(promptB).toContain('actor_beta')
        expect(promptB).not.toContain('masterkey')
        expect(promptB).not.toContain('basement_safe')

        const toolsA = resolveTools('story_01::actor_alpha', workerEnv)
        expect(toolsA.map((t) => t.name)).toEqual([
            'inspect_visible_hexes',
            'propose_hex_move',
            'propose_object_interaction',
            'emit_dialogue_turn',
        ])

        // Backward-compatible empty default when no session context supplied
        expect(customTools(workerEnv)).toEqual([])
    })

    it('enforces additionalProperties: false on all TypeBox schemas and redacts RPC errors', async () => {
        expect(InspectVisibleHexesParams.additionalProperties).toBe(false)
        expect(ProposeHexMoveParams.additionalProperties).toBe(false)
        expect(ProposeObjectInteractionParams.additionalProperties).toBe(false)
        expect(EmitDialogueTurnParams.additionalProperties).toBe(false)

        const throwingEnv: FocusWorkerEnv = {
            ...(env as unknown as FocusWorkerEnv),
            SCENE_ARBITER: {
                idFromName: () => 'fake-id' as any,
                get: () => ({
                    fetch: async () => {
                        throw new Error(
                            'Upstream failure with ghp_1234567890abcdefghijklmnopqrstuv1234',
                        )
                    },
                }),
            } as any,
        }

        const tools = createActorScopedHexmapTools(throwingEnv, {
            sessionId: 'story_01::actor_alpha',
            sceneId: 'scene_01',
            actorId: 'actor_alpha',
            snapshotHash: 'h_root',
            fencingEpoch: 1,
            capabilitySignature: 'sig_01',
        })
        const moveTool = tools.find((t) => t.name === 'propose_hex_move')!
        const out = (await moveTool.execute('call_1', {
            targetQ: 1,
            targetR: 0,
        })) as any
        expect(out.details.ok).toBe(false)
        expect(out.details.detail).not.toContain(
            'ghp_1234567890abcdefghijklmnopqrstuv1234',
        )
    })

    it('dispatches bounded turns through CharacterSessionBridge, enforces leashes and airlock, and wipes on teardown', async () => {
        const stubFetch = vi.fn(
            async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = String(input)
                if (url.endsWith('/teardown')) {
                    return new Response(
                        JSON.stringify({
                            ok: true,
                            wiped: true,
                            turnCount: 1,
                            transcriptDigest: 'a'.repeat(64),
                        }),
                        {
                            status: 200,
                            headers: { 'content-type': 'application/json' },
                        },
                    )
                }
                const parsed = JSON.parse(String(init?.body || '{}'))
                if (parsed.turnId === 't_leak') {
                    return new Response(
                        JSON.stringify({
                            toolStepsUsed: 1,
                            turn: {
                                turnId: 't_leak',
                                actorId: 'actor_alpha',
                                spokenText: 'I hid the masterkey!',
                                extractedMotorActions: [],
                                cameraParenthetical: '',
                                interlocutorPercept: 'nods',
                                vocalEnergyCdB: 500,
                            },
                        }),
                        {
                            status: 200,
                            headers: { 'content-type': 'application/json' },
                        },
                    )
                }
                if (parsed.turnId === 't_big') {
                    return new Response(
                        JSON.stringify({
                            toolStepsUsed: 1,
                            turn: {
                                turnId: 't_big',
                                actorId: 'actor_alpha',
                                spokenText: 'x'.repeat(200),
                                extractedMotorActions: [],
                                cameraParenthetical: '',
                                interlocutorPercept: '',
                                vocalEnergyCdB: 500,
                            },
                        }),
                        {
                            status: 200,
                            headers: { 'content-type': 'application/json' },
                        },
                    )
                }
                return new Response(
                    JSON.stringify({
                        toolStepsUsed: 1,
                        turn: {
                            turnId: parsed.turnId,
                            actorId: 'actor_alpha',
                            spokenText: 'Check the scratched_brass latch.',
                            extractedMotorActions: [],
                            cameraParenthetical: 'hidden pulse',
                            interlocutorPercept: 'points at rail',
                            vocalEnergyCdB: 500,
                        },
                    }),
                    {
                        status: 200,
                        headers: { 'content-type': 'application/json' },
                    },
                )
            },
        )

        const mockEnv: FocusWorkerEnv = {
            ...(env as unknown as FocusWorkerEnv),
            AGENT_SESSION: {
                idFromName: (name: string) => name as any,
                get: () => ({ fetch: stubFetch }),
            } as any,
        }

        const registry = new EdgePersonaRegistry()
        const bridge = new CharacterSessionBridge(mockEnv, registry)
        const baseReq = {
            storySessionId: 'story_01',
            sceneId: 'scene_01',
            actorId: 'actor_alpha',
            stimulus: 'Speak.',
            fencingEpoch: 1,
            dossier: makeDossier('actor_alpha'),
            actorBeliefs: makeBeliefs('actor_alpha', 'Hid masterkey'),
            mysteries: MYSTERIES,
            snapshotHash: 'h_root_p8',
        }

        // 1. Clean turn succeeds
        const okRes = await bridge.invokeCharacterTurn({
            ...baseReq,
            turnId: 't_ok',
        })
        expect(okRes.ok).toBe(true)
        expect(okRes.turn?.spokenText).toContain('scratched_brass')

        // 2. Leaked WITHHELD token blocked by airlock linter
        const leakRes = await bridge.invokeCharacterTurn({
            ...baseReq,
            turnId: 't_leak',
        })
        expect(leakRes.ok).toBe(false)
        expect(leakRes.errorCode).toBe('AIRLOCK_VIOLATION')

        // 3. Oversized turn blocked by VoiceboxTokenLeash
        const leashRes = await bridge.invokeCharacterTurn({
            ...baseReq,
            turnId: 't_big',
            tokenLeash: { maxOutputTokens: 20, maxToolSteps: 2 },
        })
        expect(leashRes.ok).toBe(false)
        expect(leashRes.errorCode).toBe('TOKEN_LEASH_EXCEEDED')

        // 4. drainAndWipeSession revokes persona and invokes deleteAll teardown
        const wipeRes = await bridge.drainAndWipeSession(
            'story_01::actor_alpha',
        )
        expect(wipeRes.ok).toBe(true)
        expect(wipeRes.wiped).toBe(true)
        expect(registry.get('story_01::actor_alpha')).toBeUndefined()
    })
})
