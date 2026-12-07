// apps/worker/src/voicebox/persona.resolver.ts
// Phase 8: Dynamic per-session persona registry for isolated character voiceboxes.
// Maps deterministic `${storySessionId}::${actorId}` session IDs to airlock-compiled
// personas and actor-scoped tool contexts. V8 isolate portable, pure 7-bit ASCII.
import {
    compileActorContextPure,
    deriveVoiceboxSessionId,
    mintActorCapabilityToken,
    type ActorCapabilityToken,
    type ActorDossier,
    type BeliefRecord,
    type CompiledActorContext,
    type UnresolvedMysteryContract,
    type VoiceboxSessionId,
} from '@camp_candor/006.focus/hunt'
import type { AgentTool } from '@funtuantw/pi-agent-cf'
import {
    createActorScopedHexmapTools,
    type ActorToolSessionContext,
    type FocusWorkerEnv,
} from '../tools.custom.js'

export interface EdgePersonaRegistration {
    storySessionId: string
    sceneId: string
    actorId: string
    dossier: ActorDossier
    actorBeliefs: Record<string, BeliefRecord>
    mysteries: Record<string, UnresolvedMysteryContract>
    snapshotHash: string
    fencingEpoch: number
}

export interface BoundEdgeSessionPersona {
    sessionId: VoiceboxSessionId
    storySessionId: string
    sceneId: string
    actorId: string
    snapshotHash: string
    fencingEpoch: number
    compiledContext: CompiledActorContext
    capability: ActorCapabilityToken
    registeredAt: number
}

/**
 * Ephemeral per-isolate registry mapping deterministic `${storySessionId}::${actorId}`
 * session IDs to their airlock-compiled personas and actor-scoped tool contexts.
 */
export class EdgePersonaRegistry {
    private readonly entries = new Map<string, BoundEdgeSessionPersona>()

    register(
        input: EdgePersonaRegistration,
        nowMs: number = Date.now(),
    ): BoundEdgeSessionPersona {
        const sessionId = deriveVoiceboxSessionId(
            input.storySessionId,
            input.actorId,
        )
        const compiledContext = compileActorContextPure({
            actor: input.dossier,
            beliefs: input.actorBeliefs,
            mysteries: input.mysteries,
        })
        const capability = mintActorCapabilityToken(
            sessionId,
            input.actorId,
            input.snapshotHash,
            nowMs,
        )
        const bound: BoundEdgeSessionPersona = {
            sessionId,
            storySessionId: input.storySessionId,
            sceneId: input.sceneId,
            actorId: input.actorId,
            snapshotHash: input.snapshotHash,
            fencingEpoch: input.fencingEpoch,
            compiledContext,
            capability,
            registeredAt: nowMs,
        }
        this.entries.set(sessionId, bound)
        return bound
    }

    get(sessionId: string): BoundEdgeSessionPersona | undefined {
        return this.entries.get(sessionId)
    }

    updateEpoch(sessionId: string, fencingEpoch: number): void {
        const entry = this.entries.get(sessionId)
        if (entry) {
            entry.fencingEpoch = fencingEpoch
        }
    }

    revokeAndDelete(sessionId: string): boolean {
        const entry = this.entries.get(sessionId)
        if (entry) {
            entry.capability.revoked = true
        }
        return this.entries.delete(sessionId)
    }

    clear(): void {
        for (const entry of this.entries.values()) {
            entry.capability.revoked = true
        }
        this.entries.clear()
    }
}

export const defaultEdgePersonaRegistry = new EdgePersonaRegistry()

/**
 * Factory creating the `resolveSessionPersona` callback for `packages/100.agent` initAgent.
 * Fails closed to a minimal non-privileged fallback if an unregistered sessionId is queried.
 */
export const createSessionPersonaResolver = (
    registry: EdgePersonaRegistry = defaultEdgePersonaRegistry,
    fallbackSystemPrompt: string = '[UNBOUND_SESSION] No character persona registered.',
) => {
    return (sessionId: string, _env: FocusWorkerEnv): string => {
        const bound = registry.get(sessionId)
        if (!bound || bound.capability.revoked) {
            return fallbackSystemPrompt
        }
        return bound.compiledContext.promptText
    }
}

/**
 * Factory creating the `resolveSessionTools` callback for `packages/100.agent` initAgent.
 * Returns strictly the 4 actor-scoped hexmap/dialogue tools bound to the verified session actorId.
 */
export const createSessionToolsResolver = (
    registry: EdgePersonaRegistry = defaultEdgePersonaRegistry,
) => {
    return (sessionId: string, env: FocusWorkerEnv): AgentTool<any>[] => {
        const bound = registry.get(sessionId)
        if (!bound || bound.capability.revoked) {
            return []
        }
        const toolCtx: ActorToolSessionContext = {
            sessionId: bound.sessionId,
            sceneId: bound.sceneId,
            actorId: bound.actorId,
            snapshotHash: bound.snapshotHash,
            fencingEpoch: bound.fencingEpoch,
            capabilitySignature: bound.capability.signature,
            callStack: [bound.actorId],
        }
        return createActorScopedHexmapTools(env, toolCtx)
    }
}
