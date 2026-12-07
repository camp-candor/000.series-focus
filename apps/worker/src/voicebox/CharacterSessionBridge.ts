// apps/worker/src/voicebox/CharacterSessionBridge.ts
// Phase 8: Bounded single-turn dispatch from SceneArbiterDO to isolated
// AgentSessionDO character voiceboxes with airlock re-linting and storage wipe.
// V8 isolate portable, pure 7-bit ASCII.
import {
    deriveVoiceboxSessionId,
    estimateTokenCount,
    lintSomaticTurnPure,
    scanEpistemicLeakPure,
    type ActorDossier,
    type AirlockViolationReceipt,
    type BeliefRecord,
    type CharacterTurnEnvelope,
    type UnresolvedMysteryContract,
    type VoiceboxDrainageReceipt,
    type VoiceboxSessionId,
    type VoiceboxTokenLeash,
} from '@camp_candor/006.focus/hunt'
import type { FocusWorkerEnv } from '../tools.custom.js'
import { redactSecrets } from '../redaction.js'
import {
    defaultEdgePersonaRegistry,
    type EdgePersonaRegistry,
} from './persona.resolver.js'

export const DEFAULT_EDGE_TOKEN_LEASH: VoiceboxTokenLeash = {
    maxOutputTokens: 320,
    maxToolSteps: 4,
}

export interface EdgeTurnDispatchRequest {
    storySessionId: string
    sceneId: string
    actorId: string
    turnId: string
    stimulus: string
    fencingEpoch: number
    dossier: ActorDossier
    actorBeliefs: Record<string, BeliefRecord>
    mysteries: Record<string, UnresolvedMysteryContract>
    snapshotHash: string
    tokenLeash?: Partial<VoiceboxTokenLeash>
}

export interface EdgeTurnDispatchResult {
    ok: boolean
    sessionId: VoiceboxSessionId
    actorId: string
    turn?: CharacterTurnEnvelope
    estimatedOutputTokens: number
    toolStepsUsed: number
    violations: AirlockViolationReceipt[]
    errorCode?:
        | 'AGENT_SESSION_BINDING_MISSING'
        | 'TOKEN_LEASH_EXCEEDED'
        | 'TOOL_STEP_LEASH_EXCEEDED'
        | 'AIRLOCK_VIOLATION'
        | 'SESSION_DISPATCH_FAILED'
    detail?: string
}

export interface EdgeDrainAndWipeResult {
    ok: boolean
    sessionId: VoiceboxSessionId
    actorId: string
    wiped: boolean
    receipt?: VoiceboxDrainageReceipt
    error?: string
}

export class CharacterSessionBridge {
    constructor(
        private readonly env: FocusWorkerEnv,
        private readonly registry: EdgePersonaRegistry = defaultEdgePersonaRegistry,
    ) {}

    /**
     * Task 8.4: Dispatches a single bounded turn to the character's isolated AgentSessionDO,
     * enforces VoiceboxTokenLeash ceilings, and re-lints the candidate turn through 04.airlock.unit.
     */
    async invokeCharacterTurn(
        req: EdgeTurnDispatchRequest,
    ): Promise<EdgeTurnDispatchResult> {
        const sessionId = deriveVoiceboxSessionId(
            req.storySessionId,
            req.actorId,
        )

        if (!this.env.AGENT_SESSION) {
            return {
                ok: false,
                sessionId,
                actorId: req.actorId,
                estimatedOutputTokens: 0,
                toolStepsUsed: 0,
                violations: [],
                errorCode: 'AGENT_SESSION_BINDING_MISSING',
                detail: 'AGENT_SESSION DurableObjectNamespace binding is not configured',
            }
        }

        const bound = this.registry.register({
            storySessionId: req.storySessionId,
            sceneId: req.sceneId,
            actorId: req.actorId,
            dossier: req.dossier,
            actorBeliefs: req.actorBeliefs,
            mysteries: req.mysteries,
            snapshotHash: req.snapshotHash,
            fencingEpoch: req.fencingEpoch,
        })

        const leash: VoiceboxTokenLeash = {
            maxOutputTokens: Math.max(
                16,
                Math.trunc(
                    req.tokenLeash?.maxOutputTokens ??
                        DEFAULT_EDGE_TOKEN_LEASH.maxOutputTokens,
                ),
            ),
            maxToolSteps: Math.max(
                1,
                Math.trunc(
                    req.tokenLeash?.maxToolSteps ??
                        DEFAULT_EDGE_TOKEN_LEASH.maxToolSteps,
                ),
            ),
        }

        try {
            const stub = this.env.AGENT_SESSION.get(
                this.env.AGENT_SESSION.idFromName(sessionId),
            )
            const response = await stub.fetch(
                'https://voicebox.internal/turn',
                {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-voicebox-session': sessionId,
                        'x-voicebox-actor': req.actorId,
                        'x-voicebox-capability': bound.capability.signature,
                        'x-voicebox-h-root': req.snapshotHash,
                        'x-fencing-epoch': String(req.fencingEpoch),
                    },
                    body: JSON.stringify({
                        turnId: req.turnId,
                        actorId: req.actorId,
                        systemPrompt: bound.compiledContext.promptText,
                        stimulus: req.stimulus,
                        maxOutputTokens: leash.maxOutputTokens,
                        maxToolSteps: leash.maxToolSteps,
                    }),
                },
            )

            if (!response.ok) {
                const errText = redactSecrets(
                    await response.text().catch(() => ''),
                )
                return {
                    ok: false,
                    sessionId,
                    actorId: req.actorId,
                    estimatedOutputTokens: 0,
                    toolStepsUsed: 0,
                    violations: [],
                    errorCode: 'SESSION_DISPATCH_FAILED',
                    detail: `HTTP_${response.status}: ${errText}`,
                }
            }

            const body = (await response.json()) as {
                turn?: CharacterTurnEnvelope
                toolStepsUsed?: number
            }
            if (!body?.turn) {
                return {
                    ok: false,
                    sessionId,
                    actorId: req.actorId,
                    estimatedOutputTokens: 0,
                    toolStepsUsed: 0,
                    violations: [],
                    errorCode: 'SESSION_DISPATCH_FAILED',
                    detail: 'MISSING_TURN_PAYLOAD',
                }
            }

            const toolStepsUsed = Math.max(
                0,
                Math.trunc(body.toolStepsUsed ?? 0),
            )
            const candidateTurn: CharacterTurnEnvelope = {
                ...body.turn,
                actorId: req.actorId,
            }
            const estimatedOutputTokens = estimateTokenCount(
                `${candidateTurn.spokenText} ${candidateTurn.interlocutorPercept} ${candidateTurn.cameraParenthetical}`,
            )

            if (toolStepsUsed > leash.maxToolSteps) {
                return {
                    ok: false,
                    sessionId,
                    actorId: req.actorId,
                    estimatedOutputTokens,
                    toolStepsUsed,
                    violations: [],
                    errorCode: 'TOOL_STEP_LEASH_EXCEEDED',
                    detail: `toolStepsUsed=${toolStepsUsed} > maxToolSteps=${leash.maxToolSteps}`,
                }
            }

            if (estimatedOutputTokens > leash.maxOutputTokens) {
                return {
                    ok: false,
                    sessionId,
                    actorId: req.actorId,
                    estimatedOutputTokens,
                    toolStepsUsed,
                    violations: [],
                    errorCode: 'TOKEN_LEASH_EXCEEDED',
                    detail: `estimatedOutputTokens=${estimatedOutputTokens} > maxOutputTokens=${leash.maxOutputTokens}`,
                }
            }

            // Re-lint returned candidate turn through 04.airlock.unit before returning to Arbiter
            const somRes = lintSomaticTurnPure({
                turn: candidateTurn,
                somatic: req.dossier.somatic,
                candidateInventory:
                    candidateTurn.candidateInventory ?? req.dossier.inventory,
            })
            const leakRes = scanEpistemicLeakPure({
                turn: candidateTurn,
                beliefs: req.actorBeliefs,
                mysteries: req.mysteries,
            })
            const violations = [...somRes.violations, ...leakRes.violations]
            if (violations.length > 0) {
                return {
                    ok: false,
                    sessionId,
                    actorId: req.actorId,
                    estimatedOutputTokens,
                    toolStepsUsed,
                    violations,
                    errorCode: 'AIRLOCK_VIOLATION',
                    detail: violations.map((v) => v.code).join(','),
                }
            }

            return {
                ok: true,
                sessionId,
                actorId: req.actorId,
                turn: candidateTurn,
                estimatedOutputTokens,
                toolStepsUsed,
                violations: [],
            }
        } catch (err: any) {
            return {
                ok: false,
                sessionId,
                actorId: req.actorId,
                estimatedOutputTokens: 0,
                toolStepsUsed: 0,
                violations: [],
                errorCode: 'SESSION_DISPATCH_FAILED',
                detail: redactSecrets(
                    String(err?.message || 'unknown bridge error'),
                ),
            }
        }
    }

    /**
     * Task 8.5: Extracts closing drainage receipt and triggers full SQLite storage purge
     * (`deleteAll`) on the character's AgentSessionDO to reclaim free-tier storage immediately.
     */
    async drainAndWipeSession(
        voiceboxSessionId: VoiceboxSessionId,
    ): Promise<EdgeDrainAndWipeResult> {
        const parts = voiceboxSessionId.split('::')
        const storySessionId = parts[0] || ''
        const actorId = parts[1] || ''
        const bound = this.registry.get(voiceboxSessionId)

        this.registry.revokeAndDelete(voiceboxSessionId)

        if (!this.env.AGENT_SESSION) {
            return {
                ok: false,
                sessionId: voiceboxSessionId,
                actorId,
                wiped: false,
                error: 'AGENT_SESSION_BINDING_MISSING',
            }
        }

        try {
            const stub = this.env.AGENT_SESSION.get(
                this.env.AGENT_SESSION.idFromName(voiceboxSessionId),
            )
            const response = await stub.fetch(
                'https://voicebox.internal/teardown',
                {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-voicebox-session': voiceboxSessionId,
                        'x-voicebox-actor': actorId,
                    },
                    body: JSON.stringify({
                        wipeStorage: true,
                        action: 'deleteAll',
                    }),
                },
            )

            const body = (await response.json().catch(() => ({}))) as any
            const receipt: VoiceboxDrainageReceipt = body?.receipt || {
                sessionId: voiceboxSessionId,
                storySessionId,
                actorId,
                snapshotHash: bound?.snapshotHash || '',
                transcriptDigest: String(body?.transcriptDigest || ''),
                turnCount: Number(body?.turnCount ?? 0),
                proposedDeltas: Array.isArray(body?.proposedDeltas)
                    ? body.proposedDeltas
                    : [],
                drainedAt: Date.now(),
            }

            return {
                ok: response.ok,
                sessionId: voiceboxSessionId,
                actorId,
                wiped: Boolean(body?.wiped ?? response.ok),
                receipt,
            }
        } catch (err: any) {
            return {
                ok: false,
                sessionId: voiceboxSessionId,
                actorId,
                wiped: false,
                error: redactSecrets(String(err?.message || 'teardown failed')),
            }
        }
    }
}
