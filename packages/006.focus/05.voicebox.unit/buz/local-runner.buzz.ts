import type { VoiceboxModel } from '../voicebox.model.js'
import type VoiceboxBit from '../fce/voicebox.bit.js'
import type State from '../../99.core/state.js'
import type { CharacterTurnEnvelope } from '../../04.airlock.unit/fce/utterance.interface.js'
import type {
    LocalTurnExecutionResult,
    VoiceboxRunnerMode,
    VoiceboxSessionDescriptor,
} from '../fce/voicebox.interface.js'
import { DEFAULT_LOCAL_BASE_URL } from './voicebox.buzz.js'

/**
 * Deterministic ASCII token estimator (4 chars per token, rounded up).
 */
export const estimateTokenCount = (text: string): number => {
    const trimmed = String(text ?? '').trim()
    if (!trimmed) return 0
    return Math.ceil(trimmed.length / 4)
}

export interface FixtureResponderInput {
    session: VoiceboxSessionDescriptor
    stimulus: string
    turnId: string
}

export interface FixtureResponderOutput {
    turn: CharacterTurnEnvelope
    toolStepsUsed?: number
}

export interface InvokeVoiceboxTurnPayload {
    sessionId: string
    turnId: string
    stimulus: string
    expectedSnapshotHash?: string
    mode?: VoiceboxRunnerMode
    /** Zero-cost deterministic responder callback for FIXTURE mode. */
    fixtureResponder?: (input: FixtureResponderInput) => FixtureResponderOutput
    /** Optional pre-canned CharacterTurnEnvelope for FIXTURE mode. */
    fixtureTurn?: CharacterTurnEnvelope
    /** Simulated tool step count for FIXTURE mode leash testing. */
    fixtureToolSteps?: number
    /** Local loopback endpoint override (defaults to http://127.0.0.1:8787). */
    endpointUrl?: string
    /** Timeout in ms for LOOPBACK_HTTP requests (default 5000). */
    timeoutMs?: number
    /** Optional fetch implementation override for deterministic unit tests. */
    fetchImpl?: typeof fetch
    nowMs?: number
}

const resolveResult = (bal: VoiceboxBit, result: LocalTurnExecutionResult) => {
    if (bal?.slv != null) {
        bal.slv({
            vbxBit: {
                idx: result.ok
                    ? 'invoke-voicebox-turn'
                    : 'invoke-voicebox-turn-err',
                dat: result,
            },
        })
    }
}

const finalizeTurnInSession = (
    session: VoiceboxSessionDescriptor,
    stimulus: string,
    turn: CharacterTurnEnvelope,
    toolStepsUsed: number,
    mode: VoiceboxRunnerMode,
    nowMs: number,
): LocalTurnExecutionResult => {
    const estimatedOutputTokens = estimateTokenCount(
        `${turn.spokenText} ${turn.interlocutorPercept} ${turn.cameraParenthetical}`,
    )

    if (toolStepsUsed > session.tokenLeash.maxToolSteps) {
        return {
            ok: false,
            sessionId: session.sessionId,
            actorId: session.actorId,
            mode,
            estimatedOutputTokens,
            toolStepsUsed,
            errorCode: 'TOOL_STEP_LEASH_EXCEEDED',
            detail: `toolStepsUsed=${toolStepsUsed} exceeds maxToolSteps=${session.tokenLeash.maxToolSteps}`,
        }
    }

    if (estimatedOutputTokens > session.tokenLeash.maxOutputTokens) {
        return {
            ok: false,
            sessionId: session.sessionId,
            actorId: session.actorId,
            mode,
            estimatedOutputTokens,
            toolStepsUsed,
            errorCode: 'TOKEN_LEASH_EXCEEDED',
            detail: `estimatedOutputTokens=${estimatedOutputTokens} exceeds maxOutputTokens=${session.tokenLeash.maxOutputTokens}`,
        }
    }

    // Stamp authoritative actorId onto the emitted turn so a voicebox cannot spoof another speaker
    const normalizedTurn: CharacterTurnEnvelope = {
        ...turn,
        actorId: session.actorId,
    }

    const baseSeq = session.transcript.length
    session.transcript.push({
        seq: baseSeq + 1,
        role: 'STIMULUS',
        content: stimulus,
        estimatedTokens: estimateTokenCount(stimulus),
        timestamp: nowMs,
    })
    session.transcript.push({
        seq: baseSeq + 2,
        role: 'ASSISTANT',
        content: normalizedTurn.spokenText,
        estimatedTokens: estimatedOutputTokens,
        timestamp: nowMs,
    })
    session.turnCount += 1

    return {
        ok: true,
        sessionId: session.sessionId,
        actorId: session.actorId,
        mode,
        turn: normalizedTurn,
        estimatedOutputTokens,
        toolStepsUsed,
    }
}

export const invokeVoiceboxTurn = (
    cpy: VoiceboxModel,
    bal: VoiceboxBit,
    _ste?: State,
) => {
    const payload = bal?.dat as InvokeVoiceboxTurnPayload | undefined
    const mode: VoiceboxRunnerMode = payload?.mode || 'FIXTURE'

    if (!payload || !payload.sessionId || !payload.turnId) {
        resolveResult(bal, {
            ok: false,
            sessionId: (payload?.sessionId || '::') as never,
            actorId: '',
            mode,
            estimatedOutputTokens: 0,
            toolStepsUsed: 0,
            errorCode: 'SESSION_NOT_FOUND',
            detail: 'INVALID_INVOKE_TURN_PAYLOAD',
        })
        return cpy
    }

    const session = cpy.sessions[payload.sessionId]
    if (!session) {
        resolveResult(bal, {
            ok: false,
            sessionId: payload.sessionId as never,
            actorId: '',
            mode,
            estimatedOutputTokens: 0,
            toolStepsUsed: 0,
            errorCode: 'SESSION_NOT_FOUND',
            detail: `Voicebox session not found: ${payload.sessionId}`,
        })
        return cpy
    }

    if (session.status !== 'ACTIVE' || !session.persona) {
        resolveResult(bal, {
            ok: false,
            sessionId: session.sessionId,
            actorId: session.actorId,
            mode,
            estimatedOutputTokens: 0,
            toolStepsUsed: 0,
            errorCode: 'SESSION_NOT_ACTIVE',
            detail: `Voicebox session is ${session.status}`,
        })
        return cpy
    }

    if (
        payload.expectedSnapshotHash &&
        payload.expectedSnapshotHash !== session.snapshotHash
    ) {
        resolveResult(bal, {
            ok: false,
            sessionId: session.sessionId,
            actorId: session.actorId,
            mode,
            estimatedOutputTokens: 0,
            toolStepsUsed: 0,
            errorCode: 'SNAPSHOT_HASH_MISMATCH',
            detail: `expected=${payload.expectedSnapshotHash} session=${session.snapshotHash}`,
        })
        return cpy
    }

    const nowMs = payload.nowMs ?? Date.now()

    if (mode === 'FIXTURE') {
        let turn: CharacterTurnEnvelope
        let toolStepsUsed = Math.max(
            0,
            Math.trunc(payload.fixtureToolSteps ?? 0),
        )

        if (payload.fixtureResponder) {
            const out = payload.fixtureResponder({
                session,
                stimulus: payload.stimulus,
                turnId: payload.turnId,
            })
            turn = out.turn
            toolStepsUsed = Math.max(
                0,
                Math.trunc(out.toolStepsUsed ?? toolStepsUsed),
            )
        } else if (payload.fixtureTurn) {
            turn = payload.fixtureTurn
        } else {
            turn = {
                turnId: payload.turnId,
                actorId: session.actorId,
                spokenText: `[${session.actorId}] Acknowledged.`,
                extractedMotorActions: [],
                cameraParenthetical: 'holds steady',
                interlocutorPercept: 'stands still',
                vocalEnergyCdB: 500,
            }
        }

        const result = finalizeTurnInSession(
            session,
            payload.stimulus,
            turn,
            toolStepsUsed,
            'FIXTURE',
            nowMs,
        )
        resolveResult(bal, result)
        return cpy
    }

    // LOOPBACK_HTTP mode: asynchronous local runner targeting 127.0.0.1:8787 (or local endpointUrl)
    const baseUrl = (
        payload.endpointUrl ||
        cpy.defaultBaseUrl ||
        DEFAULT_LOCAL_BASE_URL
    ).replace(/\/+$/, '')
    const targetUrl = `${baseUrl}/agent/${encodeURIComponent(session.sessionId)}/turn`
    const fetchFn = payload.fetchImpl || globalThis.fetch
    const controller = new AbortController()
    const timeoutMs = Math.max(100, Math.trunc(payload.timeoutMs ?? 5000))
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    fetchFn(targetUrl, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-voicebox-session': session.sessionId,
            'x-voicebox-actor': session.actorId,
            'x-voicebox-capability': session.capability.signature,
            'x-voicebox-h-root': session.snapshotHash,
        },
        body: JSON.stringify({
            turnId: payload.turnId,
            actorId: session.actorId,
            systemPrompt: session.persona.compiledContext.promptText,
            stimulus: payload.stimulus,
            maxOutputTokens: session.tokenLeash.maxOutputTokens,
            maxToolSteps: session.tokenLeash.maxToolSteps,
        }),
        signal: controller.signal,
    })
        .then(async (res) => {
            if (!res.ok) {
                throw new Error(`HTTP_${res.status}`)
            }
            const json = (await res.json()) as {
                turn?: CharacterTurnEnvelope
                toolStepsUsed?: number
            }
            if (!json || !json.turn) {
                throw new Error('MISSING_TURN_IN_RESPONSE')
            }
            const result = finalizeTurnInSession(
                session,
                payload.stimulus,
                json.turn,
                Math.max(0, Math.trunc(json.toolStepsUsed ?? 0)),
                'LOOPBACK_HTTP',
                nowMs,
            )
            resolveResult(bal, result)
        })
        .catch((err: unknown) => {
            const msg =
                err instanceof Error ? err.message : 'LOOPBACK_FETCH_ERROR'
            resolveResult(bal, {
                ok: false,
                sessionId: session.sessionId,
                actorId: session.actorId,
                mode: 'LOOPBACK_HTTP',
                estimatedOutputTokens: 0,
                toolStepsUsed: 0,
                errorCode: 'RUNNER_FAILED',
                detail: String(msg || 'LOOPBACK_FETCH_ERROR'),
            })
        })
        .finally(() => {
            clearTimeout(timer)
        })

    return cpy
}
