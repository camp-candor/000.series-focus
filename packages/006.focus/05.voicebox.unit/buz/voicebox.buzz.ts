import { createHash, createHmac } from 'node:crypto'
import type { VoiceboxModel } from '../voicebox.model.js'
import type VoiceboxBit from '../fce/voicebox.bit.js'
import type State from '../../99.core/state.js'
import {
    ALLOWED_ACTOR_SCOPED_TOOLS,
    type ActorCapabilityToken,
    type ProposedStateDelta,
    type ScopedToolIntent,
    type ScopedToolValidationResult,
    type SessionPersonaEnvelope,
    type VoiceboxDrainageReceipt,
    type VoiceboxSessionDescriptor,
    type VoiceboxSessionId,
    type VoiceboxTokenLeash,
} from '../fce/voicebox.interface.js'

export const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:8787'
export const DEFAULT_MAX_OUTPUT_TOKENS = 320
export const DEFAULT_MAX_TOOL_STEPS = 4

const CAPABILITY_HMAC_SALT = 'series-focus-local-ocap-v1'
const ALLOWED_TOOL_SET = new Set<string>(ALLOWED_ACTOR_SCOPED_TOOLS)

/**
 * Derives the canonical deterministic session key: `${storySessionId}::${actorId}`.
 */
export const deriveVoiceboxSessionId = (
    storySessionId: string,
    actorId: string,
): VoiceboxSessionId => `${storySessionId.trim()}::${actorId.trim()}`

/**
 * Deterministic HMAC-SHA256 object capability token scoped strictly to one actor session and H_root.
 */
export const mintActorCapabilityToken = (
    sessionId: VoiceboxSessionId,
    actorId: string,
    snapshotHash: string,
    issuedAt: number = Date.now(),
): ActorCapabilityToken => {
    const payload = `${sessionId}|${actorId}|${snapshotHash}`
    const signature = createHmac('sha256', CAPABILITY_HMAC_SALT)
        .update(payload, 'utf8')
        .digest('hex')
    return {
        tokenId: `ocap_${signature.slice(0, 16)}`,
        sessionId,
        actorId,
        snapshotHash,
        signature,
        issuedAt,
        revoked: false,
    }
}

/**
 * Computes a deterministic SHA-256 digest over a session's private transcript entries.
 */
export const computeTranscriptDigest = (
    session: VoiceboxSessionDescriptor,
): string => {
    const serialized = JSON.stringify(
        session.transcript.map((entry) => ({
            seq: entry.seq,
            role: entry.role,
            content: entry.content,
            estimatedTokens: entry.estimatedTokens,
        })),
    )
    return createHash('sha256').update(serialized, 'utf8').digest('hex')
}

/**
 * Pure Scoped Per-Actor Tool Binding Guard:
 * Ensures a character voicebox can only submit intents for its own verified actorId
 * using an unrevoked capability token and an allowlisted spatial/dialogue tool name.
 */
export const validateScopedToolIntentPure = (
    cpy: VoiceboxModel,
    intent: ScopedToolIntent,
): ScopedToolValidationResult => {
    const session = cpy.sessions[intent.sessionId]
    if (!session) {
        return {
            ok: false,
            code: 'SESSION_NOT_FOUND',
            detail: `Voicebox session not found: ${intent.sessionId}`,
        }
    }
    if (session.status !== 'ACTIVE') {
        return {
            ok: false,
            code: 'SESSION_NOT_ACTIVE',
            detail: `Voicebox session is ${session.status}: ${intent.sessionId}`,
        }
    }
    if (
        session.capability.revoked ||
        cpy.revokedTokens[intent.capabilityToken]
    ) {
        return {
            ok: false,
            code: 'CAPABILITY_REVOKED',
            detail: `Capability token has been revoked for session ${intent.sessionId}`,
        }
    }
    if (intent.capabilityToken !== session.capability.signature) {
        return {
            ok: false,
            code: 'CAPABILITY_MISMATCH',
            detail: `Capability signature mismatch for session ${intent.sessionId}`,
        }
    }
    if (intent.actorId !== session.actorId) {
        return {
            ok: false,
            code: 'ACTOR_IMPERSONATION_BLOCKED',
            detail: `Session ${intent.sessionId} bound to ${session.actorId} cannot invoke tool as ${intent.actorId}`,
        }
    }
    if (!ALLOWED_TOOL_SET.has(intent.toolName)) {
        return {
            ok: false,
            code: 'FORBIDDEN_TOOL_NAME',
            detail: `Tool is not permitted for actor voicebox sessions: ${intent.toolName}`,
        }
    }

    return {
        ok: true,
        code: 'ALLOWED',
        detail: `Scoped tool intent verified for ${session.actorId}:${intent.toolName}`,
    }
}

export const initVoicebox = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    cpy.idx = bal?.idx || 'vbx00'
    cpy.sessions = {}
    cpy.revokedTokens = {}
    cpy.drainageReceipts = {}
    cpy.defaultBaseUrl =
        typeof bal?.src === 'string' && bal.src.trim().length > 0
            ? bal.src.trim()
            : DEFAULT_LOCAL_BASE_URL

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'init-voicebox',
                dat: {
                    ok: true,
                    idx: cpy.idx,
                    defaultBaseUrl: cpy.defaultBaseUrl,
                },
            },
        })
    }
    return cpy
}

export interface SpawnVoiceboxPayload {
    storySessionId: string
    actorId: string
    persona: SessionPersonaEnvelope
    tokenLeash?: Partial<VoiceboxTokenLeash>
    nowMs?: number
}

export const spawnVoiceboxSession = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const payload = bal?.dat as SpawnVoiceboxPayload | undefined
    if (
        !payload ||
        !payload.storySessionId ||
        !payload.actorId ||
        !payload.persona ||
        !payload.persona.compiledContext
    ) {
        if (bal?.slv != null) {
            bal.slv({
                vbxBit: {
                    idx: 'spawn-voicebox-err',
                    dat: { ok: false, error: 'INVALID_SPAWN_VOICEBOX_PAYLOAD' },
                },
            })
        }
        return cpy
    }

    if (payload.persona.actorId !== payload.actorId) {
        if (bal?.slv != null) {
            bal.slv({
                vbxBit: {
                    idx: 'spawn-voicebox-err',
                    dat: {
                        ok: false,
                        error: `PERSONA_ACTOR_MISMATCH: expected=${payload.actorId} got=${payload.persona.actorId}`,
                    },
                },
            })
        }
        return cpy
    }

    const sessionId = deriveVoiceboxSessionId(
        payload.storySessionId,
        payload.actorId,
    )
    const existing = cpy.sessions[sessionId]

    if (existing) {
        if (existing.status === 'CLOSED') {
            if (bal?.slv != null) {
                bal.slv({
                    vbxBit: {
                        idx: 'spawn-voicebox-err',
                        dat: {
                            ok: false,
                            error: `SESSION_TOMBSTONED:${sessionId}`,
                        },
                    },
                })
            }
            return cpy
        }

        // Idempotent spawn guard: return existing active session without duplicating state
        if (bal?.slv != null) {
            bal.slv({
                vbxBit: {
                    idx: 'spawn-voicebox',
                    dat: { ok: true, idempotent: true, session: existing },
                },
            })
        }
        return cpy
    }

    const nowMs = payload.nowMs ?? Date.now()
    const snapshotHash =
        payload.persona.snapshotHash ||
        (payload.persona.compiledContext as unknown as Record<string, string>)
            .snapshotHash ||
        ''
    const tokenLeash: VoiceboxTokenLeash = {
        maxOutputTokens: Math.max(
            16,
            Math.trunc(
                payload.tokenLeash?.maxOutputTokens ??
                    DEFAULT_MAX_OUTPUT_TOKENS,
            ),
        ),
        maxToolSteps: Math.max(
            1,
            Math.trunc(
                payload.tokenLeash?.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS,
            ),
        ),
    }

    const capability = mintActorCapabilityToken(
        sessionId,
        payload.actorId,
        snapshotHash,
        nowMs,
    )
    const descriptor: VoiceboxSessionDescriptor = {
        sessionId,
        storySessionId: payload.storySessionId.trim(),
        actorId: payload.actorId.trim(),
        snapshotHash,
        status: 'ACTIVE',
        persona: payload.persona,
        tokenLeash,
        capability,
        transcript: [],
        proposedDeltas: [],
        turnCount: 0,
        createdAt: nowMs,
        closedAt: null,
    }

    cpy.sessions[sessionId] = descriptor

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'spawn-voicebox',
                dat: { ok: true, idempotent: false, session: descriptor },
            },
        })
    }
    return cpy
}

export const readVoiceboxSession = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const sessionId = bal?.idx || bal?.dat?.sessionId
    const session = sessionId ? cpy.sessions[sessionId] || null : null

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'read-voicebox',
                dat: { ok: session !== null, session },
            },
        })
    }
    return cpy
}

export const listVoiceboxSessions = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const ids = Object.keys(cpy.sessions).sort()
    const sessions = ids.map((id) => cpy.sessions[id])

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'list-voicebox',
                lst: ids,
                dat: { count: ids.length, sessions },
            },
        })
    }
    return cpy
}

export const validateScopedToolIntent = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const intent = bal?.dat as ScopedToolIntent | undefined
    if (!intent || !intent.sessionId || !intent.toolName) {
        if (bal?.slv != null) {
            bal.slv({
                vbxBit: {
                    idx: 'validate-tool-intent-err',
                    dat: {
                        ok: false,
                        code: 'SESSION_NOT_FOUND',
                        detail: 'INVALID_TOOL_INTENT',
                    },
                },
            })
        }
        return cpy
    }

    const result = validateScopedToolIntentPure(cpy, intent)

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'validate-tool-intent',
                dat: result,
            },
        })
    }
    return cpy
}

export const drainVoiceboxSession = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const sessionId = bal?.idx || bal?.dat?.sessionId
    const session = sessionId ? cpy.sessions[sessionId] : undefined
    const extraDeltas: ProposedStateDelta[] = Array.isArray(
        bal?.dat?.proposedDeltas,
    )
        ? bal.dat.proposedDeltas
        : []

    if (!session) {
        if (bal?.slv != null) {
            bal.slv({
                vbxBit: {
                    idx: 'drain-voicebox-err',
                    dat: { ok: false, error: 'SESSION_NOT_FOUND' },
                },
            })
        }
        return cpy
    }

    if (extraDeltas.length > 0) {
        session.proposedDeltas.push(...extraDeltas)
    }

    const receipt: VoiceboxDrainageReceipt = {
        sessionId: session.sessionId,
        storySessionId: session.storySessionId,
        actorId: session.actorId,
        snapshotHash: session.snapshotHash,
        transcriptDigest: computeTranscriptDigest(session),
        turnCount: session.turnCount,
        proposedDeltas: [...session.proposedDeltas],
        drainedAt: bal?.dat?.nowMs ?? Date.now(),
    }

    if (session.status === 'ACTIVE') {
        session.status = 'DRAINED'
    }
    cpy.drainageReceipts[session.sessionId] = receipt

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'drain-voicebox',
                dat: { ok: true, receipt },
            },
        })
    }
    return cpy
}

export const teardownVoiceboxSession = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const sessionId = bal?.idx || bal?.dat?.sessionId
    const session = sessionId ? cpy.sessions[sessionId] : undefined

    if (!session) {
        if (bal?.slv != null) {
            bal.slv({
                vbxBit: {
                    idx: 'teardown-voicebox-err',
                    dat: { ok: false, error: 'SESSION_NOT_FOUND' },
                },
            })
        }
        return cpy
    }

    // Ensure a drainage receipt is sealed before vaporizing ephemeral buffers
    let receipt = cpy.drainageReceipts[session.sessionId]
    if (!receipt) {
        receipt = {
            sessionId: session.sessionId,
            storySessionId: session.storySessionId,
            actorId: session.actorId,
            snapshotHash: session.snapshotHash,
            transcriptDigest: computeTranscriptDigest(session),
            turnCount: session.turnCount,
            proposedDeltas: [...session.proposedDeltas],
            drainedAt: bal?.dat?.nowMs ?? Date.now(),
        }
        cpy.drainageReceipts[session.sessionId] = receipt
    }

    // Revoke capability token and wipe ephemeral transcript and persona from memory
    session.capability.revoked = true
    cpy.revokedTokens[session.capability.signature] = true
    session.transcript = []
    session.proposedDeltas = []
    session.persona = null
    session.status = 'CLOSED'
    session.closedAt = bal?.dat?.nowMs ?? Date.now()

    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: 'teardown-voicebox',
                dat: {
                    ok: true,
                    sessionId: session.sessionId,
                    revokedTokenId: session.capability.tokenId,
                    receipt,
                },
            },
        })
    }
    return cpy
}
