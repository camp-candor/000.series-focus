import { Hono } from 'hono'
import { coreTools, type Env } from './tools.core.js'
import type { FocusWorkerEnv } from './tools.custom.js'
import agent, { ActAgt, getActiveWorker } from '@camp_candor/100.agent/hunt'
import focus, { ActFoc } from '@camp_candor/006.focus/hunt'
import {
    createSessionPersonaResolver,
    createSessionToolsResolver,
    defaultEdgePersonaRegistry,
} from './voicebox/persona.resolver.js'
import { CharacterSessionBridge } from './voicebox/CharacterSessionBridge.js'
import { SceneArbiterDO } from './arbiter/SceneArbiterDO.js'
import { spoke3Routes } from './spoke3.routes.js'

// ----------------------------------------------------------------------------
// :: DETERMINISTIC LLM & DEVOPS SYSTEM PROMPT
// ----------------------------------------------------------------------------

const cfModel: any = {
    id: '@cf/meta/llama-3.2-3b-instruct',
    api: 'openai-completions',
    provider: 'openai',
    baseUrl: '',
    reasoning: false,
    input: ['text'],
    temperature: 0.1,
    compat: {
        supportsStore: false,
        supportsDeveloperRole: false,
        supportsStrictMode: false,
    },
}

const agentPrompt = `
You are repo-bot, the deterministic DevOps Control Plane and Git Mechanic.
You possess a suite of deterministic Git and CI surveillance instruments:
1. 'get_commit_sha': Captures the immutable base rollback anchor (S_clean) before modifying branches.
2. 'create_ephemeral_branch': Creates an isolated work branch (spec/TASK-XX-<short-sha>). Direct commits to main are forbidden.
3. 'write_repo_file': Writes bounded UTF-8 content to an ephemeral branch.
4. 'create_pull_request': Opens a Pull Request from an ephemeral branch to trunk for validation.
5. 'inspect_repo_checks': Queries repository commits and evaluates check-run CI outcomes.

OPERATIONAL INVARIANTS:
- Always capture S_clean via get_commit_sha before creating branches.
- Never modify files directly on main or production tracking branches.
- Output deterministic, structured summaries following tool execution.
`

agent.hunt(ActAgt.INIT_AGENT, {
    src: agentPrompt,
    dat: {
        cfModel,
        coreTools,
        resolveSessionPersona: createSessionPersonaResolver(
            defaultEdgePersonaRegistry,
        ),
        resolveSessionTools: createSessionToolsResolver(
            defaultEdgePersonaRegistry,
        ),
    },
})

// ----------------------------------------------------------------------------
// :: HONO ROUTER
// ----------------------------------------------------------------------------

const app = new Hono<{ Bindings: FocusWorkerEnv }>()

// Singleton registry instance tracking scene TTLs for the daily cron reaper.
export const SCENE_REGISTRY_ID = '__SCENE_REGISTRY__'

// ----------------------------------------------------------------------------
// :: SCENE INGRESS HELPERS (PHASE 9)
// ----------------------------------------------------------------------------

const getSceneArbiterStub = (
    env: FocusWorkerEnv,
    sceneId: string,
): DurableObjectStub => {
    const namespace = env.SCENE_ARBITER as DurableObjectNamespace | undefined
    if (!namespace) {
        throw new Error('SCENE_ARBITER_BINDING_MISSING')
    }
    return namespace.get(namespace.idFromName(sceneId))
}

const parseJsonSafe = async (
    req: Request,
): Promise<{ ok: true; data: any } | { ok: false }> => {
    try {
        const text = await req.text()
        if (!text) {
            return { ok: true, data: {} }
        }
        return { ok: true, data: JSON.parse(text) }
    } catch {
        return { ok: false }
    }
}

const forwardArbiterJson = async (
    stub: DurableObjectStub,
    path: string,
    init?: RequestInit,
): Promise<Response> => {
    const response = await stub.fetch(`https://arbiter.internal${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        ...init,
    })
    const body = await response.json().catch(() => ({}))
    return new Response(JSON.stringify(body), {
        status: response.status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    })
}

// Root Health & Verification Endpoint
app.get('/', async (c) => {
    const bit = await focus.hunt(ActFoc.TEST_FOCUS, {})
    return c.text(`NPM AGENT EDGE CONTROL PLANE IS LIVE ${JSON.stringify(bit)}`)
})

// Structured Diagnostics Endpoint (Satisfies packages/000.agent switchboard probe)
app.get('/health', async (c) => {
    const bit = await agent.hunt(ActAgt.HEALTH_AGENT, { dat: { c } })
    return c.json(bit.agnBit.dat, 200)
})

// Spoke 3 Edge Gateway (Phase 8): stateless pre-DO airlock + /spoke/* routes
app.route('/spoke', spoke3Routes)

// Fast-Path Oracle Endpoint
app.get('/oracle', async (c) => {
    const src = '@cf/meta/llama-3.2-3b-instruct'
    const bit = await agent.hunt(ActAgt.ORACLE_AGENT, { src, dat: { c } })
    return c.text(bit.agnBit.dat)
})

// Durable Object Session Ingress
app.all('/agent/*', async (c) => {
    const bit = await agent.hunt(ActAgt.CATCHALL_AGENT, { dat: { c } })
    return bit.agnBit.dat
})

// ----------------------------------------------------------------------------
// :: PHASE 9: DISCRETE SCENE LIFECYCLE ROUTES
// ----------------------------------------------------------------------------

// Launch a scene: forwards genesis to SceneArbiterDO and registers its TTL.
app.post('/api/scene/:sceneId/start', async (c) => {
    const sceneId = c.req.param('sceneId')
    let stub: DurableObjectStub
    try {
        stub = getSceneArbiterStub(c.env, sceneId)
    } catch {
        return c.json(
            { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
            503,
        )
    }
    const parsed = await parseJsonSafe(c.req.raw)
    if (!parsed.ok) {
        return c.json({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
    }
    let arbiterRes: Response
    try {
        arbiterRes = await stub.fetch('https://arbiter.internal/genesis', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...parsed.data, sceneId }),
        })
    } catch (err: any) {
        return c.json(
            {
                ok: false,
                error: 'ARBITER_RPC_ERROR',
                detail: String(err?.message || 'genesis failed'),
            },
            500,
        )
    }
    const arbiterBody = (await arbiterRes.json().catch(() => ({}))) as any
    if (arbiterRes.status === 200) {
        try {
            const stateRes = await stub.fetch('https://arbiter.internal/state')
            const stateBody = (await stateRes.json().catch(() => null)) as any
            const actorIds = Array.isArray(stateBody?.actorIds)
                ? stateBody.actorIds.map((id: unknown) => String(id))
                : []
            const expiresAt =
                typeof stateBody?.meta?.idleExpiresAt === 'number'
                    ? stateBody.meta.idleExpiresAt
                    : Date.now() + 30 * 60 * 1000
            const registry = getSceneArbiterStub(c.env, SCENE_REGISTRY_ID)
            await registry.fetch('https://arbiter.internal/registry/upsert', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sceneId, actorIds, expiresAt }),
            })
        } catch {
            // registry tracking is best-effort; genesis already committed
        }
    }
    return c.json(arbiterBody, arbiterRes.status as any)
})

// Commit a turn: direct envelope or bounded voicebox dispatch via bridge.
app.post('/api/scene/:sceneId/step', async (c) => {
    const sceneId = c.req.param('sceneId')
    let stub: DurableObjectStub
    try {
        stub = getSceneArbiterStub(c.env, sceneId)
    } catch {
        return c.json(
            { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
            503,
        )
    }
    const parsed = await parseJsonSafe(c.req.raw)
    if (!parsed.ok) {
        return c.json({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
    }
    const body = parsed.data || {}
    if (body.dispatchVoicebox === true) {
        const actorId = String(body.actorId || '')
        const turnId = String(body.turnId || '')
        if (!actorId || !turnId || !body.dossier) {
            return c.json({ ok: false, error: 'INVALID_DISPATCH_PAYLOAD' }, 400)
        }
        const expectedEpoch =
            typeof body.expectedEpoch === 'number' ? body.expectedEpoch : 1
        const bridge = new CharacterSessionBridge(c.env)
        const dispatch = await bridge.invokeCharacterTurn({
            storySessionId: sceneId,
            sceneId,
            actorId,
            turnId,
            stimulus: String(body.stimulus ?? ''),
            fencingEpoch: expectedEpoch,
            dossier: body.dossier,
            actorBeliefs: body.actorBeliefs || {},
            mysteries: body.mysteries || {},
            snapshotHash: String(body.snapshotHash || 'unsealed'),
        })
        if (!dispatch.ok || !dispatch.turn) {
            return c.json(
                {
                    ok: false,
                    error: dispatch.errorCode || 'SESSION_DISPATCH_FAILED',
                    detail: dispatch.detail || 'voicebox dispatch failed',
                    violations: dispatch.violations || [],
                },
                422,
            )
        }
        return forwardArbiterJson(stub, '/turn/commit', {
            body: JSON.stringify({
                expectedEpoch,
                turn: dispatch.turn,
            }),
        })
    }
    return forwardArbiterJson(stub, '/turn/commit', {
        body: JSON.stringify({
            expectedEpoch: body.expectedEpoch,
            turn: body.turn,
        }),
    })
})

// Epistemically scoped state view with optional ?actorId=... scoping.
app.get('/api/scene/:sceneId/state', async (c) => {
    const sceneId = c.req.param('sceneId')
    let stub: DurableObjectStub
    try {
        stub = getSceneArbiterStub(c.env, sceneId)
    } catch {
        return c.json(
            { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
            503,
        )
    }
    const actorId = c.req.query('actorId')
    const suffix = actorId
        ? `/state?actorId=${encodeURIComponent(actorId)}`
        : '/state'
    const arbiterRes = await stub.fetch(`https://arbiter.internal${suffix}`)
    const arbiterBody = await arbiterRes.json().catch(() => ({}))
    return c.json(arbiterBody, arbiterRes.status as any)
})

// Showrunner horizon override with monotonic epoch fencing.
app.post('/api/scene/:sceneId/horizon', async (c) => {
    const sceneId = c.req.param('sceneId')
    let stub: DurableObjectStub
    try {
        stub = getSceneArbiterStub(c.env, sceneId)
    } catch {
        return c.json(
            { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
            503,
        )
    }
    const parsed = await parseJsonSafe(c.req.raw)
    if (!parsed.ok) {
        return c.json({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
    }
    return forwardArbiterJson(stub, '/horizon', {
        body: JSON.stringify(parsed.data || {}),
    })
})

// Teardown: drain voiceboxes, wipe SQLite storage, clear registry entry.
app.post('/api/scene/:sceneId/teardown', async (c) => {
    const sceneId = c.req.param('sceneId')
    let stub: DurableObjectStub
    try {
        stub = getSceneArbiterStub(c.env, sceneId)
    } catch {
        return c.json(
            { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
            503,
        )
    }
    const parsed = await parseJsonSafe(c.req.raw)
    if (!parsed.ok) {
        return c.json({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
    }
    const body = parsed.data || {}
    const wipeStorage = body.wipeStorage === true
    let actorIds: string[] = Array.isArray(body.actorIds)
        ? body.actorIds.map((id: unknown) => String(id))
        : []
    if (actorIds.length === 0) {
        try {
            const stateRes = await stub.fetch('https://arbiter.internal/state')
            const stateBody = (await stateRes.json().catch(() => null)) as any
            if (Array.isArray(stateBody?.actorIds)) {
                actorIds = stateBody.actorIds.map((id: unknown) => String(id))
            }
        } catch {
            actorIds = []
        }
    }
    let voiceboxesDrained = 0
    if (c.env.AGENT_SESSION) {
        const bridge = new CharacterSessionBridge(c.env)
        for (const actorId of actorIds) {
            try {
                const receipt = await bridge.drainAndWipeSession(
                    `${sceneId}::${actorId}` as any,
                )
                if (receipt.wiped || receipt.ok) {
                    voiceboxesDrained += 1
                }
            } catch {
                // per-actor drainage is best-effort during teardown
            }
        }
    }
    const arbiterRes = await forwardArbiterJson(stub, '/teardown', {
        body: JSON.stringify({ wipeStorage }),
    })
    const arbiterBody = (await arbiterRes.json().catch(() => ({}))) as any
    try {
        const registry = getSceneArbiterStub(c.env, SCENE_REGISTRY_ID)
        await registry.fetch('https://arbiter.internal/registry/remove', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sceneId }),
        })
    } catch {
        // registry cleanup is best-effort; teardown already committed
    }
    return c.json({
        ok: true,
        sceneId,
        wiped: Boolean(arbiterBody?.wiped),
        voiceboxesDrained,
    })
})

// Hibernatable WebSocket observer streaming upgrade.
app.get('/api/scene/:sceneId/ws', async (c) => {
    const sceneId = c.req.param('sceneId')
    const upgrade = c.req.raw.headers.get('Upgrade')
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return c.json({ ok: false, error: 'UPGRADE_REQUIRED' }, 426)
    }
    let stub: DurableObjectStub
    try {
        stub = getSceneArbiterStub(c.env, sceneId)
    } catch {
        return c.json(
            { ok: false, error: 'SCENE_ARBITER_BINDING_MISSING' },
            503,
        )
    }
    const url = new URL(c.req.url)
    return stub.fetch(
        new Request(`https://arbiter.internal/ws${url.search}`, c.req.raw),
    )
})

// ----------------------------------------------------------------------------
// :: PHASE 9: SCHEDULED LIFECYCLE REAPER (DAILY 03:00 UTC CRON)
// ----------------------------------------------------------------------------

export const runScheduledSceneReaper = async (
    env: FocusWorkerEnv,
    nowMs: number = Date.now(),
): Promise<{
    sweptScenes: string[]
    wipedVoiceboxes: number
    purgedSpokeScratch: number
}> => {
    const sweptScenes: string[] = []
    let wipedVoiceboxes = 0
    let purgedSpokeScratch = 0
    const scratchCutoffMs = nowMs - 24 * 60 * 60 * 1000

    const purgeSpokeScratchForScene = async (sceneId: string) => {
        if (!env.SCENE_ARBITER) return
        try {
            const purgeStub = env.SCENE_ARBITER.get(
                env.SCENE_ARBITER.idFromName(sceneId),
            )
            const purgeRes = await purgeStub.fetch(
                'https://arbiter.internal/spoke/purge-scratch',
                {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ cutoffMs: scratchCutoffMs }),
                },
            )
            const purgeBody = (await purgeRes.json().catch(() => null)) as any
            if (typeof purgeBody?.purgedPreparedCount === 'number') {
                purgedSpokeScratch += purgeBody.purgedPreparedCount
            }
        } catch {
            // scratch purge is best-effort per scene
        }
    }

    try {
        if (!env.SCENE_ARBITER) {
            return { sweptScenes, wipedVoiceboxes, purgedSpokeScratch }
        }
        const registry = env.SCENE_ARBITER.get(
            env.SCENE_ARBITER.idFromName(SCENE_REGISTRY_ID),
        )
        const expiredRes = await registry.fetch(
            `https://arbiter.internal/registry/expired?nowMs=${nowMs}`,
        )
        const expiredBody = (await expiredRes.json().catch(() => null)) as any
        const expired = Array.isArray(expiredBody?.expired)
            ? expiredBody.expired
            : []
        const bridge = new CharacterSessionBridge(env)
        for (const item of expired) {
            const sceneId = String(item?.sceneId || '')
            if (!sceneId) {
                continue
            }
            await purgeSpokeScratchForScene(sceneId)
            const actorIds = Array.isArray(item?.actorIds)
                ? item.actorIds.map((id: unknown) => String(id))
                : []
            for (const actorId of actorIds) {
                try {
                    const receipt = await bridge.drainAndWipeSession(
                        `${sceneId}::${actorId}` as any,
                    )
                    if (receipt.wiped || receipt.ok) {
                        wipedVoiceboxes += 1
                    }
                } catch {
                    // per-actor drainage is best-effort during reaping
                }
            }
            try {
                const stub = env.SCENE_ARBITER.get(
                    env.SCENE_ARBITER.idFromName(sceneId),
                )
                await stub.fetch('https://arbiter.internal/teardown', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ wipeStorage: true }),
                })
            } catch {
                // scene wipe is best-effort; registry entry is still cleared
            }
            try {
                await registry.fetch(
                    'https://arbiter.internal/registry/remove',
                    {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ sceneId }),
                    },
                )
            } catch {
                // registry cleanup is best-effort
            }
            sweptScenes.push(sceneId)
        }

        // Reclaim orphaned default-scene PREPARED scratch rows even when no
        // scene registry entry has expired.
        await purgeSpokeScratchForScene('default-scene')
    } catch {
        // reaper never throws; partial sweeps are reported as-is
    }
    return { sweptScenes, wipedVoiceboxes, purgedSpokeScratch }
}

export const AgentSessionDO = getActiveWorker().AgentSessionDO
export { SceneArbiterDO }

export default {
    fetch: app.fetch,
    async scheduled(
        _controller: ScheduledController,
        env: FocusWorkerEnv,
        ctx: ExecutionContext,
    ): Promise<void> {
        ctx.waitUntil(runScheduledSceneReaper(env))
    },
}

// Keep Env import referenced for legacy tooling type surface.
export type { Env }
