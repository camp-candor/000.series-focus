// apps/worker/src/tools.custom.ts
// Phase 8: Actor-scoped TypeBox hexmap and dialogue tools with capability-tagged
// RPC to SceneArbiterDO. V8 isolate portable, pure 7-bit ASCII.
import type { AgentTool } from '@funtuantw/pi-agent-cf'
import { Type, type Static } from '@sinclair/typebox'
import type {
    CallStackTrace,
    VoiceboxSessionId,
} from '@camp_candor/006.focus/hunt'
import type { Env } from './tools.core.js'
import { redactSecrets } from './redaction.js'

export interface FocusWorkerEnv extends Omit<Env, 'AGENT_SESSION'> {
    SCENE_ARBITER?: DurableObjectNamespace
    AGENT_SESSION?: DurableObjectNamespace
    SPOKE3_CONTRACT_VERSION?: string
}

export interface ActorToolSessionContext {
    sessionId: VoiceboxSessionId
    sceneId: string
    actorId: string
    snapshotHash: string
    fencingEpoch: number
    capabilitySignature: string
    callStack?: CallStackTrace
}

// ----------------------------------------------------------------------------
// :: STRICT TYPEBOX SCHEMAS (additionalProperties: false REQUIRED)
// ----------------------------------------------------------------------------

export const InspectVisibleHexesParams = Type.Object(
    {
        radius: Type.Optional(Type.Integer({ minimum: 1, maximum: 15 })),
    },
    { additionalProperties: false },
)
export type InspectVisibleHexesInput = Static<typeof InspectVisibleHexesParams>

export const ProposeHexMoveParams = Type.Object(
    {
        targetQ: Type.Integer({ minimum: -1024, maximum: 1024 }),
        targetR: Type.Integer({ minimum: -1024, maximum: 1024 }),
        facing: Type.Optional(Type.Integer({ minimum: 0, maximum: 5 })),
    },
    { additionalProperties: false },
)
export type ProposeHexMoveInput = Static<typeof ProposeHexMoveParams>

export const ProposeObjectInteractionParams = Type.Object(
    {
        txId: Type.String({ minLength: 1, maxLength: 64 }),
        intentKind: Type.String({ minLength: 1, maxLength: 64 }),
        targetActorIds: Type.Array(
            Type.String({ minLength: 1, maxLength: 64 }),
            {
                minItems: 0,
                maxItems: 8,
            },
        ),
        itemId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
    },
    { additionalProperties: false },
)
export type ProposeObjectInteractionInput = Static<
    typeof ProposeObjectInteractionParams
>

export const EmitDialogueTurnParams = Type.Object(
    {
        turnId: Type.String({ minLength: 1, maxLength: 64 }),
        spokenText: Type.String({ minLength: 0, maxLength: 1200 }),
        extractedMotorActions: Type.Array(
            Type.String({ minLength: 1, maxLength: 64 }),
            {
                maxItems: 12,
            },
        ),
        cameraParenthetical: Type.String({ minLength: 0, maxLength: 400 }),
        interlocutorPercept: Type.String({ minLength: 0, maxLength: 400 }),
        vocalEnergyCdB: Type.Integer({ minimum: 0, maximum: 1400 }),
    },
    { additionalProperties: false },
)
export type EmitDialogueTurnInput = Static<typeof EmitDialogueTurnParams>

// ----------------------------------------------------------------------------
// :: CAPABILITY-TAGGED RPC HELPER TO SceneArbiterDO
// ----------------------------------------------------------------------------

const buildArbiterHeaders = (
    ctx: ActorToolSessionContext,
): Record<string, string> => ({
    'content-type': 'application/json',
    'x-voicebox-session': ctx.sessionId,
    'x-voicebox-actor': ctx.actorId,
    'x-voicebox-capability': ctx.capabilitySignature,
    'x-voicebox-h-root': ctx.snapshotHash,
    'x-fencing-epoch': String(ctx.fencingEpoch),
})

const rpcToSceneArbiter = async (
    env: FocusWorkerEnv,
    ctx: ActorToolSessionContext,
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: any }> => {
    if (!env.SCENE_ARBITER) {
        return {
            ok: false,
            status: 503,
            data: { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
        }
    }

    try {
        const stub = env.SCENE_ARBITER.get(
            env.SCENE_ARBITER.idFromName(ctx.sceneId),
        )
        const response = await stub.fetch(`https://arbiter.internal${path}`, {
            method,
            headers: buildArbiterHeaders(ctx),
            ...(body ? { body: JSON.stringify(body) } : {}),
        })
        const data = await response
            .json()
            .catch(() => ({ ok: false, error: 'INVALID_JSON' }))
        return { ok: response.ok, status: response.status, data }
    } catch (err: any) {
        return {
            ok: false,
            status: 500,
            data: {
                ok: false,
                error: 'ARBITER_RPC_ERROR',
                detail: redactSecrets(
                    String(err?.message || 'unknown rpc failure'),
                ),
            },
        }
    }
}

const formatToolResult = (payload: unknown) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    details: payload,
})

// ----------------------------------------------------------------------------
// :: ACTOR-SCOPED HEXMAP and DIALOGUE TOOLS (4 ALLOWLISTED TOOLS)
// ----------------------------------------------------------------------------

export const createActorScopedHexmapTools = (
    env: FocusWorkerEnv,
    ctx: ActorToolSessionContext,
): AgentTool<any>[] => {
    const inspectVisibleHexes: AgentTool<typeof InspectVisibleHexesParams> = {
        name: 'inspect_visible_hexes',
        label: 'Inspect Visible Hexes',
        description:
            'Queries the calling actor scoped state and visible transcript from SceneArbiterDO.',
        parameters: InspectVisibleHexesParams,
        execute: async (_toolCallId, params: InspectVisibleHexesInput) => {
            const res = await rpcToSceneArbiter(
                env,
                ctx,
                'GET',
                `/state?actorId=${encodeURIComponent(ctx.actorId)}`,
            )
            return formatToolResult({
                ...res.data,
                requestedRadius: params.radius ?? 15,
                actorId: ctx.actorId,
            })
        },
    }

    const proposeHexMove: AgentTool<typeof ProposeHexMoveParams> = {
        name: 'propose_hex_move',
        label: 'Propose Hex Move',
        description:
            'Submits a capability-tagged axial hex movement intent for the calling actor to SceneArbiterDO.',
        parameters: ProposeHexMoveParams,
        execute: async (_toolCallId, params: ProposeHexMoveInput) => {
            const res = await rpcToSceneArbiter(
                env,
                ctx,
                'POST',
                '/spatial/move',
                {
                    actorId: ctx.actorId,
                    targetQ: params.targetQ,
                    targetR: params.targetR,
                    ...(params.facing !== undefined
                        ? { facing: params.facing }
                        : {}),
                    expectedEpoch: ctx.fencingEpoch,
                    callStack: ctx.callStack || [],
                },
            )
            return formatToolResult(res.data)
        },
    }

    const proposeObjectInteraction: AgentTool<
        typeof ProposeObjectInteractionParams
    > = {
        name: 'propose_object_interaction',
        label: 'Propose Object Interaction',
        description:
            'Prepares an alphanumerically ordered two-phase commit lease for a contested object interaction.',
        parameters: ProposeObjectInteractionParams,
        execute: async (_toolCallId, params: ProposeObjectInteractionInput) => {
            const participants = Array.from(
                new Set([ctx.actorId, ...params.targetActorIds]),
            )
            const res = await rpcToSceneArbiter(
                env,
                ctx,
                'POST',
                '/tx/prepare',
                {
                    txId: params.txId,
                    actorIds: participants,
                    expectedEpoch: ctx.fencingEpoch,
                    intentKind: params.intentKind,
                    payload: {
                        initiatorActorId: ctx.actorId,
                        ...(params.itemId ? { itemId: params.itemId } : {}),
                    },
                },
            )
            return formatToolResult(res.data)
        },
    }

    const emitDialogueTurn: AgentTool<typeof EmitDialogueTurnParams> = {
        name: 'emit_dialogue_turn',
        label: 'Emit Dialogue Turn',
        description:
            'Submits a dual-channel dialogue turn separating audience cameraParenthetical from external interlocutorPercept.',
        parameters: EmitDialogueTurnParams,
        execute: async (_toolCallId, params: EmitDialogueTurnInput) => {
            const res = await rpcToSceneArbiter(
                env,
                ctx,
                'POST',
                '/turn/commit',
                {
                    expectedEpoch: ctx.fencingEpoch,
                    turn: {
                        turnId: params.turnId,
                        actorId: ctx.actorId,
                        spokenText: params.spokenText,
                        extractedMotorActions: params.extractedMotorActions,
                        cameraParenthetical: params.cameraParenthetical,
                        interlocutorPercept: params.interlocutorPercept,
                        vocalEnergyCdB: params.vocalEnergyCdB,
                    },
                },
            )
            return formatToolResult(res.data)
        },
    }

    return [
        inspectVisibleHexes,
        proposeHexMove,
        proposeObjectInteraction,
        emitDialogueTurn,
    ]
}

/**
 * Returns sovereign custom tools. When invoked without an actor session context,
 * returns an empty array to remain backward-compatible with baseline worker tests.
 */
export const customTools = (
    env: FocusWorkerEnv,
    sessionCtx?: ActorToolSessionContext,
): AgentTool<any>[] => {
    if (!sessionCtx) return []
    return createActorScopedHexmapTools(env, sessionCtx)
}
