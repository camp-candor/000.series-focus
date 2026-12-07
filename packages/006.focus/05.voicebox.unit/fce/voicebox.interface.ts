import type { CompiledActorContext } from '../../04.airlock.unit/fce/airlock.interface.js'
import type { CharacterTurnEnvelope } from '../../04.airlock.unit/fce/utterance.interface.js'

/** Deterministic voicebox session identifier: `${storySessionId}::${actorId}` */
export type VoiceboxSessionId = `${string}::${string}`

export type VoiceboxSessionStatus = 'ACTIVE' | 'DRAINED' | 'CLOSED'

export type VoiceboxRunnerMode = 'FIXTURE' | 'LOOPBACK_HTTP'

/** Allowed actor-scoped spatial and dialogue tool names. Global world lookups are strictly forbidden. */
export const ALLOWED_ACTOR_SCOPED_TOOLS = [
    'inspect_visible_hexes',
    'propose_hex_move',
    'propose_object_interaction',
    'emit_dialogue_turn',
] as const

export type AllowedActorToolName = (typeof ALLOWED_ACTOR_SCOPED_TOOLS)[number]

/**
 * Persona binding envelope compiled exclusively by 04.airlock.unit (COMPILE_ACTOR_CONTEXT).
 * Prevents raw, un-scrubbed dossiers from entering any character voicebox.
 */
export interface SessionPersonaEnvelope {
    actorId: string
    compiledContext: CompiledActorContext
    snapshotHash: string
    compiledAt: number
}

export interface VoiceboxTokenLeash {
    /** Hard ceiling on estimated output tokens per turn (default 320). */
    maxOutputTokens: number
    /** Hard ceiling on tool invocations permitted within a single turn (default 4). */
    maxToolSteps: number
}

export interface ActorCapabilityToken {
    tokenId: string
    sessionId: VoiceboxSessionId
    actorId: string
    snapshotHash: string
    signature: string
    issuedAt: number
    revoked: boolean
}

export interface ScopedToolIntent {
    sessionId: VoiceboxSessionId
    actorId: string
    toolName: string
    capabilityToken: string
    params: Record<string, unknown>
}

export interface ScopedToolValidationResult {
    ok: boolean
    code:
        | 'ALLOWED'
        | 'SESSION_NOT_FOUND'
        | 'SESSION_NOT_ACTIVE'
        | 'CAPABILITY_REVOKED'
        | 'CAPABILITY_MISMATCH'
        | 'ACTOR_IMPERSONATION_BLOCKED'
        | 'FORBIDDEN_TOOL_NAME'
    detail: string
}

export interface VoiceboxTranscriptEntry {
    seq: number
    role: 'STIMULUS' | 'ASSISTANT' | 'TOOL_INTENT'
    content: string
    estimatedTokens: number
    timestamp: number
}

export interface ProposedStateDelta {
    deltaId: string
    actorId: string
    kind: 'SOMATIC_DELTA' | 'BELIEF_DELTA' | 'INVENTORY_DELTA' | 'CUSTOM_NOTE'
    payload: Record<string, unknown>
}

export interface VoiceboxDrainageReceipt {
    sessionId: VoiceboxSessionId
    storySessionId: string
    actorId: string
    snapshotHash: string
    transcriptDigest: string
    turnCount: number
    proposedDeltas: ProposedStateDelta[]
    drainedAt: number
}

export interface VoiceboxSessionDescriptor {
    sessionId: VoiceboxSessionId
    storySessionId: string
    actorId: string
    snapshotHash: string
    status: VoiceboxSessionStatus
    persona: SessionPersonaEnvelope | null
    tokenLeash: VoiceboxTokenLeash
    capability: ActorCapabilityToken
    transcript: VoiceboxTranscriptEntry[]
    proposedDeltas: ProposedStateDelta[]
    turnCount: number
    createdAt: number
    closedAt: number | null
}

export interface LocalTurnExecutionResult {
    ok: boolean
    sessionId: VoiceboxSessionId
    actorId: string
    mode: VoiceboxRunnerMode
    turn?: CharacterTurnEnvelope
    estimatedOutputTokens: number
    toolStepsUsed: number
    errorCode?:
        | 'SESSION_NOT_FOUND'
        | 'SESSION_NOT_ACTIVE'
        | 'SNAPSHOT_HASH_MISMATCH'
        | 'TOKEN_LEASH_EXCEEDED'
        | 'TOOL_STEP_LEASH_EXCEEDED'
        | 'RUNNER_FAILED'
    detail?: string
}

export default interface Voicebox {
    idx: string
    sessions: Record<string, VoiceboxSessionDescriptor>
    revokedTokens: Record<string, boolean>
    drainageReceipts: Record<string, VoiceboxDrainageReceipt>
    defaultBaseUrl: string
}
