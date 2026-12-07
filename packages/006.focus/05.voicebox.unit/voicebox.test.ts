import { describe, it, expect, beforeEach, vi } from 'vitest'
import sim, { ActAir, ActVbx } from '../hunt.js'
import { EpistemicHorizonEnum } from '../02.cast.unit/fce/belief.interface.js'
import type { ActorDossier } from '../02.cast.unit/fce/dossier.interface.js'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from '../02.cast.unit/fce/belief.interface.js'
import { deriveVoiceboxSessionId } from './buz/voicebox.buzz.js'

const makeDossier = (actorId: string): ActorDossier => ({
    actorId,
    displayName: `Actor ${actorId}`,
    surfaceWant: 'Stay calm',
    actualWant: 'Protect private objectives',
    somatic: {
        availableArms: 2,
        bannedKineticVerbs: ['vault'],
        visualAcuityBp: 10000,
        auditoryThresholdCdB: 250,
        vocalImpairmentFlag: false,
    },
    inventory: [],
    voiceRail: {
        registerTag:
            actorId === 'actor_alpha'
                ? 'clipped_declarative'
                : 'hesitant_inquisitive',
        idiolectTics: [
            actorId === 'actor_alpha' ? 'short sentences' : 'asks questions',
        ],
        bannedVocabulary: [],
    },
    escalationCeiling: { maxTier: 3, breakCondition: 'Direct threat' },
    refusalVectors: [],
})

const MYSTERIES: Record<string, UnresolvedMysteryContract> = {
    topic_vault_key: {
        topicId: 'topic_vault_key',
        summary: 'Key hidden in basement_safe',
        bannedAttenuationTokens: ['masterkey', 'basement_safe'],
        permittedClueTokens: ['scratched_brass'],
    },
}

const compilePersona = async (
    actorId: string,
    beliefs: Record<string, BeliefRecord>,
    snapshotHash = 'h_root_v1',
) => {
    const res = await sim.hunt(ActAir.COMPILE_ACTOR_CONTEXT, {
        dat: {
            actor: makeDossier(actorId),
            beliefs,
            mysteries: MYSTERIES,
        },
    })
    return {
        actorId,
        compiledContext: res.airBit.dat.context,
        snapshotHash,
        compiledAt: 1700000000000,
    }
}

describe('05.voicebox.unit -- Local Character Voicebox Session Abstraction', () => {
    beforeEach(async () => {
        await sim.hunt(ActVbx.INIT_VOICEBOX, { idx: 'vbx-test' })
    })

    it('spawns deterministic idempotent sessions and isolates multi-character personas and transcripts', async () => {
        const personaA = await compilePersona('actor_alpha', {
            topic_vault_key: {
                holderId: 'actor_alpha',
                topicId: 'topic_vault_key',
                proposition: 'Witnessed key hidden in safe',
                horizon: EpistemicHorizonEnum.FACTUAL_WITNESS,
                confidenceBp: 10000,
                sourceEventId: 'evt_1',
                contributingEventIds: ['evt_1'],
                sourceType: 'DIRECT_PERCEPT',
                hopCount: 0,
            },
        })
        const personaB = await compilePersona('actor_beta', {
            topic_vault_key: {
                holderId: 'actor_beta',
                topicId: 'topic_vault_key',
                proposition: '',
                horizon: EpistemicHorizonEnum.TOTAL_IGNORANCE,
                confidenceBp: 0,
                sourceEventId: 'evt_0',
                contributingEventIds: [],
                sourceType: 'SHOWRUNNER_OVERRIDE',
                hopCount: 0,
            },
        })

        const spawnA1 = await sim.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: 'story_01',
                actorId: 'actor_alpha',
                persona: personaA,
            },
        })
        const spawnA2 = await sim.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: 'story_01',
                actorId: 'actor_alpha',
                persona: personaA,
            },
        })
        const spawnB = await sim.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: 'story_01',
                actorId: 'actor_beta',
                persona: personaB,
            },
        })

        expect(spawnA1.vbxBit.dat.ok).toBe(true)
        expect(spawnA1.vbxBit.dat.idempotent).toBe(false)
        expect(spawnA2.vbxBit.dat.idempotent).toBe(true)
        expect(spawnA1.vbxBit.dat.session.sessionId).toBe(
            deriveVoiceboxSessionId('story_01', 'actor_alpha'),
        )
        expect(
            spawnB.vbxBit.dat.session.persona.compiledContext.promptText,
        ).not.toContain('basement_safe')

        // Invoke a turn on actor_alpha and verify actor_beta transcript remains completely isolated
        const turnA = await sim.hunt(ActVbx.INVOKE_VOICEBOX_TURN, {
            dat: {
                sessionId: 'story_01::actor_alpha',
                turnId: 'turn_01',
                stimulus: 'Where were you at midnight?',
                mode: 'FIXTURE',
                fixtureTurn: {
                    turnId: 'turn_01',
                    actorId: 'actor_alpha',
                    spokenText: 'Checking the lower latch.',
                    extractedMotorActions: [],
                    cameraParenthetical: 'avoids eye contact',
                    interlocutorPercept: 'glances down',
                    vocalEnergyCdB: 500,
                },
            },
        })
        expect(turnA.vbxBit.dat.ok).toBe(true)

        const readA = await sim.hunt(ActVbx.READ_VOICEBOX_SESSION, {
            idx: 'story_01::actor_alpha',
        })
        const readB = await sim.hunt(ActVbx.READ_VOICEBOX_SESSION, {
            idx: 'story_01::actor_beta',
        })
        expect(readA.vbxBit.dat.session.transcript.length).toBe(2)
        expect(readB.vbxBit.dat.session.transcript).toEqual([])
    })

    it('enforces scoped per-actor tool guards against impersonation and global world lookups', async () => {
        const personaA = await compilePersona('actor_alpha', {})
        const spawn = await sim.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: 'story_01',
                actorId: 'actor_alpha',
                persona: personaA,
            },
        })
        const capSig = spawn.vbxBit.dat.session.capability.signature

        const allowed = await sim.hunt(ActVbx.VALIDATE_SCOPED_TOOL_INTENT, {
            dat: {
                sessionId: 'story_01::actor_alpha',
                actorId: 'actor_alpha',
                toolName: 'propose_hex_move',
                capabilityToken: capSig,
                params: { targetQ: 1, targetR: 0 },
            },
        })
        expect(allowed.vbxBit.dat.ok).toBe(true)
        expect(allowed.vbxBit.dat.code).toBe('ALLOWED')

        const impersonation = await sim.hunt(
            ActVbx.VALIDATE_SCOPED_TOOL_INTENT,
            {
                dat: {
                    sessionId: 'story_01::actor_alpha',
                    actorId: 'actor_beta',
                    toolName: 'propose_hex_move',
                    capabilityToken: capSig,
                    params: { targetQ: 1, targetR: 0 },
                },
            },
        )
        expect(impersonation.vbxBit.dat.ok).toBe(false)
        expect(impersonation.vbxBit.dat.code).toBe(
            'ACTOR_IMPERSONATION_BLOCKED',
        )

        const globalLookup = await sim.hunt(
            ActVbx.VALIDATE_SCOPED_TOOL_INTENT,
            {
                dat: {
                    sessionId: 'story_01::actor_alpha',
                    actorId: 'actor_alpha',
                    toolName: 'query_global_world_secrets',
                    capabilityToken: capSig,
                    params: {},
                },
            },
        )
        expect(globalLookup.vbxBit.dat.ok).toBe(false)
        expect(globalLookup.vbxBit.dat.code).toBe('FORBIDDEN_TOOL_NAME')
    })

    it('enforces VoiceboxTokenLeash ceilings and supports local LOOPBACK_HTTP execution', async () => {
        const personaA = await compilePersona('actor_alpha', {})
        await sim.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: 'story_01',
                actorId: 'actor_alpha',
                persona: personaA,
                tokenLeash: { maxOutputTokens: 20, maxToolSteps: 2 },
            },
        })

        // Oversized spokenText exceeds maxOutputTokens (20 tokens = 80 chars)
        const tokenBreach = await sim.hunt(ActVbx.INVOKE_VOICEBOX_TURN, {
            dat: {
                sessionId: 'story_01::actor_alpha',
                turnId: 'turn_big',
                stimulus: 'Speak.',
                mode: 'FIXTURE',
                fixtureTurn: {
                    turnId: 'turn_big',
                    actorId: 'actor_alpha',
                    spokenText: 'x'.repeat(120),
                    extractedMotorActions: [],
                    cameraParenthetical: '',
                    interlocutorPercept: '',
                    vocalEnergyCdB: 500,
                },
            },
        })
        expect(tokenBreach.vbxBit.dat.ok).toBe(false)
        expect(tokenBreach.vbxBit.dat.errorCode).toBe('TOKEN_LEASH_EXCEEDED')

        // Excessive tool steps exceeds maxToolSteps (2)
        const stepBreach = await sim.hunt(ActVbx.INVOKE_VOICEBOX_TURN, {
            dat: {
                sessionId: 'story_01::actor_alpha',
                turnId: 'turn_steps',
                stimulus: 'Move.',
                mode: 'FIXTURE',
                fixtureToolSteps: 5,
            },
        })
        expect(stepBreach.vbxBit.dat.ok).toBe(false)
        expect(stepBreach.vbxBit.dat.errorCode).toBe('TOOL_STEP_LEASH_EXCEEDED')

        // LOOPBACK_HTTP mode with mocked local fetch targeting 127.0.0.1:8787
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                toolStepsUsed: 1,
                turn: {
                    turnId: 'turn_http',
                    actorId: 'actor_alpha',
                    spokenText: 'Quiet.',
                    extractedMotorActions: [],
                    cameraParenthetical: 'still',
                    interlocutorPercept: 'nods',
                    vocalEnergyCdB: 450,
                },
            }),
        })

        const httpTurn = await sim.hunt(ActVbx.INVOKE_VOICEBOX_TURN, {
            dat: {
                sessionId: 'story_01::actor_alpha',
                turnId: 'turn_http',
                stimulus: 'Report.',
                mode: 'LOOPBACK_HTTP',
                fetchImpl: mockFetch as never,
            },
        })
        expect(httpTurn.vbxBit.dat.ok).toBe(true)
        expect(mockFetch).toHaveBeenCalledTimes(1)
        expect(String(mockFetch.mock.calls[0][0])).toContain(
            'http://127.0.0.1:8787/agent/',
        )
    })

    it('drains receipts, revokes capability tokens, and purges transcripts on teardown', async () => {
        const personaA = await compilePersona('actor_alpha', {})
        const spawn = await sim.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: 'story_01',
                actorId: 'actor_alpha',
                persona: personaA,
            },
        })
        const capSig = spawn.vbxBit.dat.session.capability.signature

        await sim.hunt(ActVbx.INVOKE_VOICEBOX_TURN, {
            dat: {
                sessionId: 'story_01::actor_alpha',
                turnId: 'turn_01',
                stimulus: 'Hello.',
                mode: 'FIXTURE',
            },
        })

        const drain = await sim.hunt(ActVbx.DRAIN_VOICEBOX_SESSION, {
            idx: 'story_01::actor_alpha',
            dat: {
                proposedDeltas: [
                    {
                        deltaId: 'd_01',
                        actorId: 'actor_alpha',
                        kind: 'CUSTOM_NOTE',
                        payload: { note: 'scene_end' },
                    },
                ],
            },
        })
        expect(drain.vbxBit.dat.ok).toBe(true)
        expect(drain.vbxBit.dat.receipt.transcriptDigest).toMatch(
            /^[a-f0-9]{64}$/,
        )
        expect(drain.vbxBit.dat.receipt.proposedDeltas.length).toBe(1)

        const teardown = await sim.hunt(ActVbx.TEARDOWN_VOICEBOX_SESSION, {
            idx: 'story_01::actor_alpha',
        })
        expect(teardown.vbxBit.dat.ok).toBe(true)

        const afterRead = await sim.hunt(ActVbx.READ_VOICEBOX_SESSION, {
            idx: 'story_01::actor_alpha',
        })
        expect(afterRead.vbxBit.dat.session.status).toBe('CLOSED')
        expect(afterRead.vbxBit.dat.session.transcript).toEqual([])
        expect(afterRead.vbxBit.dat.session.persona).toBeNull()

        const revokedCheck = await sim.hunt(
            ActVbx.VALIDATE_SCOPED_TOOL_INTENT,
            {
                dat: {
                    sessionId: 'story_01::actor_alpha',
                    actorId: 'actor_alpha',
                    toolName: 'propose_hex_move',
                    capabilityToken: capSig,
                    params: {},
                },
            },
        )
        expect(revokedCheck.vbxBit.dat.ok).toBe(false)
    })
})
