import { Hono, type Context } from 'hono'
import {
    sanitizeSceneId,
    scanQueryStringForCredentials,
    validateSpoke3IngressEnvelope,
} from '@camp_candor/006.focus/spoke-ingress'
import { SPOKE3_WIRE_VERSION } from '@camp_candor/006.focus/hunt'
import { redactObject, redactSecrets } from './redaction.js'
import type { FocusWorkerEnv } from './tools.custom.js'

type Spoke3Context = Context<{ Bindings: FocusWorkerEnv }>

export const spoke3Routes = new Hono<{ Bindings: FocusWorkerEnv }>()

const NO_STORE_HEADERS: Record<string, string> = {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
}

const respondJson = (
    c: Spoke3Context,
    payload: Record<string, unknown>,
    status: number,
): Response => {
    const scrubbed = redactObject(payload) as Record<string, unknown>
    return c.json(scrubbed, status as any, NO_STORE_HEADERS)
}

const resolveSceneStub = (
    c: Spoke3Context,
    bodySceneId?: unknown,
): { sceneId: string; stub: DurableObjectStub } | null => {
    const ns = c.env.SCENE_ARBITER
    if (!ns) return null
    const rawId =
        c.req.header('X-Scene-Id') ??
        c.req.header('x-scene-id') ??
        (typeof bodySceneId === 'string' ? bodySceneId : undefined) ??
        c.req.query('sceneId')
    const sceneId = sanitizeSceneId(rawId)
    const id = ns.idFromName(sceneId)
    return { sceneId, stub: ns.get(id) }
}

const checkQueryCredentials = (c: Spoke3Context): Response | null => {
    const url = new URL(c.req.url)
    const qs = url.search.replace(/^\?/, '')
    const scan = scanQueryStringForCredentials(qs)
    if (!scan.ok) {
        return respondJson(
            c,
            {
                ok: false,
                persisted: false,
                code: 'CREDENTIAL_IN_QUERY_FORBIDDEN',
                wireVersion: SPOKE3_WIRE_VERSION,
                detail: `Credential key '${scan.key}' is forbidden in query string`,
            },
            400,
        )
    }
    return null
}

const parseOptionalJsonBody = async (
    c: Spoke3Context,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false }> => {
    const rawText = await c.req.text()
    if (!rawText || rawText.trim().length === 0) {
        return { ok: true, data: {} }
    }
    try {
        const parsed = JSON.parse(rawText)
        if (
            parsed === null ||
            typeof parsed !== 'object' ||
            Array.isArray(parsed)
        ) {
            return { ok: false }
        }
        return { ok: true, data: parsed as Record<string, unknown> }
    } catch {
        return { ok: false }
    }
}

const forwardToSceneArbiter = async (
    c: Spoke3Context,
    internalPath: string,
    method: 'GET' | 'POST',
    body?: Record<string, unknown>,
): Promise<Response> => {
    const resolved = resolveSceneStub(c, body?.sceneId)
    if (!resolved) {
        return respondJson(
            c,
            {
                ok: false,
                persisted: false,
                code: 'SCENE_ARBITER_UNBOUND',
                wireVersion: SPOKE3_WIRE_VERSION,
                detail: 'SCENE_ARBITER Durable Object binding is unavailable',
            },
            503,
        )
    }

    const { sceneId, stub } = resolved
    try {
        const doResp = await stub.fetch(
            `https://arbiter.internal${internalPath}`,
            {
                method,
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
                    'X-Scene-Id': sceneId,
                },
                ...(method === 'POST'
                    ? { body: JSON.stringify({ sceneId, ...(body ?? {}) }) }
                    : {}),
            },
        )

        const payload = (await doResp.json()) as Record<string, unknown>
        return respondJson(c, payload, doResp.status)
    } catch (err: any) {
        const safeMsg = redactSecrets(
            String(err?.message ?? 'SCENE_ARBITER_PROXY_FAILED'),
        )
        return respondJson(
            c,
            {
                ok: false,
                persisted: false,
                code: 'PROXY_ERROR',
                wireVersion: SPOKE3_WIRE_VERSION,
                sceneId,
                detail: safeMsg,
            },
            500,
        )
    }
}

// 1. GET /spoke/health (Zero SQLite writes; persisted: false)
spoke3Routes.get('/health', async (c) => {
    const credErr = checkQueryCredentials(c)
    if (credErr) return credErr
    return forwardToSceneArbiter(c, '/spoke/health', 'GET')
})

// 2. GET /spoke/anchor (Zero SQLite writes; frozen read-only H_root anchor)
spoke3Routes.get('/anchor', async (c) => {
    const credErr = checkQueryCredentials(c)
    if (credErr) return credErr
    return forwardToSceneArbiter(c, '/spoke/anchor', 'GET')
})

// 3. POST /spoke/verify (Zero SQLite writes; delegated 02.cast provenance audit)
spoke3Routes.post('/verify', async (c) => {
    const credErr = checkQueryCredentials(c)
    if (credErr) return credErr
    const parsed = await parseOptionalJsonBody(c)
    if (!parsed.ok) {
        return respondJson(
            c,
            {
                ok: false,
                persisted: false,
                code: 'INVALID_JSON_BODY',
                wireVersion: SPOKE3_WIRE_VERSION,
                detail: 'Request body must be a valid JSON object',
            },
            400,
        )
    }
    const preCheck = validateSpoke3IngressEnvelope({
        wireVersion: SPOKE3_WIRE_VERSION,
        operation: 'VERIFY_PROVENANCE',
        sceneId: sanitizeSceneId(
            c.req.header('X-Scene-Id') ?? parsed.data.sceneId,
        ),
        payload: parsed.data,
    })
    if (!preCheck.ok) {
        return respondJson(
            c,
            preCheck as unknown as Record<string, unknown>,
            preCheck.httpStatus,
        )
    }
    return forwardToSceneArbiter(c, '/spoke/verify', 'POST', parsed.data)
})

// 4. POST /spoke/prepare (Pre-DO airlock screen; zero canonical cast mutation)
spoke3Routes.post('/prepare', async (c) => {
    const credErr = checkQueryCredentials(c)
    if (credErr) return credErr
    const parsed = await parseOptionalJsonBody(c)
    if (!parsed.ok) {
        return respondJson(
            c,
            {
                ok: false,
                persisted: false,
                code: 'INVALID_JSON_BODY',
                wireVersion: SPOKE3_WIRE_VERSION,
                detail: 'Request body must be a valid JSON object',
            },
            400,
        )
    }
    const sceneId = sanitizeSceneId(
        c.req.header('X-Scene-Id') ?? parsed.data.sceneId,
    )
    const preCheck = validateSpoke3IngressEnvelope({
        wireVersion:
            typeof parsed.data.wireVersion === 'string'
                ? parsed.data.wireVersion
                : SPOKE3_WIRE_VERSION,
        operation: 'PREPARE',
        sceneId,
        payload: parsed.data,
    })
    if (!preCheck.ok) {
        return respondJson(
            c,
            preCheck as unknown as Record<string, unknown>,
            preCheck.httpStatus,
        )
    }
    return forwardToSceneArbiter(c, '/spoke/prepare', 'POST', {
        ...parsed.data,
        sceneId,
    })
})

// 5. POST /spoke/commit (Pre-DO airlock screen; atomic SQLite UUIDv7 commit)
spoke3Routes.post('/commit', async (c) => {
    const credErr = checkQueryCredentials(c)
    if (credErr) return credErr
    const parsed = await parseOptionalJsonBody(c)
    if (!parsed.ok) {
        return respondJson(
            c,
            {
                ok: false,
                persisted: false,
                code: 'INVALID_JSON_BODY',
                wireVersion: SPOKE3_WIRE_VERSION,
                detail: 'Request body must be a valid JSON object',
            },
            400,
        )
    }
    const sceneId = sanitizeSceneId(
        c.req.header('X-Scene-Id') ?? parsed.data.sceneId,
    )
    const preCheck = validateSpoke3IngressEnvelope({
        wireVersion:
            typeof parsed.data.wireVersion === 'string'
                ? parsed.data.wireVersion
                : SPOKE3_WIRE_VERSION,
        operation: 'COMMIT',
        sceneId,
        payload: parsed.data,
    })
    if (!preCheck.ok) {
        return respondJson(
            c,
            preCheck as unknown as Record<string, unknown>,
            preCheck.httpStatus,
        )
    }
    return forwardToSceneArbiter(c, '/spoke/commit', 'POST', {
        ...parsed.data,
        sceneId,
    })
})
