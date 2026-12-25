import * as ActCst from '../../02.cast.unit/cast.action.js'
import * as ActAir from '../../04.airlock.unit/airlock.action.js'
import * as ActCnd from '../../06.conductor.unit/conductor.action.js'
import type { TurnRecord } from '../../06.conductor.unit/fce/conductor.interface.js'
import type State from '../../99.core/state.js'
import * as ActSpk from '../spoke.action.js'
import type SpokeBit from '../fce/spoke.bit.js'
import {
    DEFAULT_SPOKE3_LOOPBACK_HOST,
    DEFAULT_SPOKE3_LOOPBACK_PORT,
    SPOKE3_WIRE_VERSION,
    type Spoke3ClearanceRole,
    type Spoke3LoopbackHandle,
    type Spoke3LoopbackRequest,
    type Spoke3LoopbackResponse,
    type Spoke3LoopbackServerFactory,
} from '../fce/spoke.interface.js'
import type { SpokeModel } from '../spoke.model.js'
import {
    sanitizeSceneId,
    scanQueryStringForCredentials,
} from './ingress.buzz.js'
import { formatRoleScrimmedTurn } from './scrim.buzz.js'
import { syncSpokeSlice } from './spoke.buzz.js'

const NO_STORE_HEADERS: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

let activeLoopbackHandle: Spoke3LoopbackHandle | null = null

export const getActiveSpoke3LoopbackHandle = (): Spoke3LoopbackHandle | null =>
    activeLoopbackHandle

const jsonResponse = (
    status: number,
    body: Record<string, unknown>,
): Spoke3LoopbackResponse => ({
    status,
    headers: { ...NO_STORE_HEADERS },
    body,
})

const parseJsonBody = (
    bodyText?: string,
): { ok: true; data: Record<string, any> } | { ok: false } => {
    if (!bodyText || bodyText.trim().length === 0) {
        return { ok: true, data: {} }
    }
    try {
        const parsed = JSON.parse(bodyText)
        if (
            parsed === null ||
            typeof parsed !== 'object' ||
            Array.isArray(parsed)
        ) {
            return { ok: false }
        }
        return { ok: true, data: parsed as Record<string, any> }
    } catch {
        return { ok: false }
    }
}

const splitUrl = (
    rawUrl: string,
): { pathname: string; queryString: string } => {
    const qIdx = rawUrl.indexOf('?')
    if (qIdx < 0) return { pathname: rawUrl, queryString: '' }
    return {
        pathname: rawUrl.slice(0, qIdx),
        queryString: rawUrl.slice(qIdx + 1),
    }
}

const getHeaderCI = (
    headers: Record<string, string | undefined> | undefined,
    name: string,
): string | undefined => {
    if (!headers) return undefined
    const target = name.toLowerCase()
    for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === target) return headers[k]
    }
    return undefined
}

const parseQueryParam = (
    queryString: string,
    key: string,
): string | undefined => {
    if (!queryString) return undefined
    for (const part of queryString.split('&')) {
        const eq = part.indexOf('=')
        const k = eq >= 0 ? part.slice(0, eq) : part
        if (k === key) {
            return eq >= 0 ? decodeURIComponent(part.slice(eq + 1)) : ''
        }
    }
    return undefined
}

/**
 * Pure 100% V8-portable Spoke 3 HTTP router.
 * Serves /spoke/*, /api/cast/*, /api/airlock/*, and /api/scene/:sceneId/*.
 */
export const handleSpoke3LoopbackRequest = async (
    ste: State,
    req: Spoke3LoopbackRequest,
): Promise<Spoke3LoopbackResponse> => {
    const method = (req.method || 'GET').toUpperCase()
    const { pathname, queryString } = splitUrl(req.url || '/')

    const credCheck = scanQueryStringForCredentials(queryString)
    if ('key' in credCheck) {
        return jsonResponse(400, {
            ok: false,
            code: 'CREDENTIAL_IN_QUERY_FORBIDDEN',
            wireVersion: SPOKE3_WIRE_VERSION,
            detail: `Credential key '${credCheck.key}' is forbidden in query string`,
        })
    }

    const headerSceneId = getHeaderCI(req.headers, 'x-scene-id')
    const querySceneId = parseQueryParam(queryString, 'sceneId')
    const defaultSceneId = sanitizeSceneId(headerSceneId ?? querySceneId)

    const parsed = parseJsonBody(req.bodyText)
    if (!parsed.ok) {
        return jsonResponse(400, {
            ok: false,
            code: 'INVALID_JSON_BODY',
            wireVersion: SPOKE3_WIRE_VERSION,
            detail: 'Request body must be a valid JSON object',
        })
    }
    const body = (parsed as { ok: true; data: Record<string, any> }).data

    // ---- /spoke/* routes ----
    if (method === 'GET' && pathname === '/spoke/health') {
        const res = await ste.hunt(ActSpk.HEALTH_SPOKE, {
            src: defaultSceneId,
        })
        return jsonResponse(200, res?.spkBit?.dat ?? { ok: true })
    }

    if (method === 'GET' && pathname === '/spoke/anchor') {
        const res = await ste.hunt(ActSpk.ANCHOR_SPOKE, {
            src: defaultSceneId,
        })
        return jsonResponse(200, res?.spkBit?.dat ?? { ok: true })
    }

    if (method === 'POST' && pathname === '/spoke/verify') {
        const res = await ste.hunt(ActSpk.VERIFY_PROVENANCE_SPOKE, {})
        return jsonResponse(res?.spkBit?.val ?? 200, res?.spkBit?.dat ?? {})
    }

    if (method === 'POST' && pathname === '/spoke/prepare') {
        const res = await ste.hunt(ActSpk.PREPARE_SPOKE_SETTLEMENT, {
            dat: { sceneId: defaultSceneId, ...body },
        })
        return jsonResponse(res?.spkBit?.val ?? 200, res?.spkBit?.dat ?? {})
    }

    if (method === 'POST' && pathname === '/spoke/commit') {
        const res = await ste.hunt(ActSpk.COMMIT_SPOKE_SETTLEMENT, {
            dat: { sceneId: defaultSceneId, ...body },
        })
        return jsonResponse(res?.spkBit?.val ?? 200, res?.spkBit?.dat ?? {})
    }

    // ---- /api/cast/* routes ----
    if (method === 'GET' && pathname === '/api/cast/actors') {
        const res = await ste.hunt(ActCst.LIST_ACTORS, {})
        return jsonResponse(200, { ok: true, actors: res?.cstBit?.lst ?? [] })
    }

    if (method === 'POST' && pathname === '/api/cast/actors') {
        const res = await ste.hunt(ActCst.REGISTER_ACTOR, { dat: body })
        const ok = res?.cstBit?.idx !== 'register-actor-err'
        return jsonResponse(ok ? 200 : 422, { ok, result: res?.cstBit })
    }

    const castActorMatch = pathname.match(/^\/api\/cast\/actors\/([^/]+)$/)
    if (method === 'GET' && castActorMatch) {
        const res = await ste.hunt(ActCst.READ_ACTOR, {
            src: decodeURIComponent(castActorMatch[1]),
        })
        const ok = res?.cstBit?.idx !== 'read-actor-err'
        return jsonResponse(ok ? 200 : 404, { ok, result: res?.cstBit })
    }

    if (method === 'POST' && pathname === '/api/cast/mysteries') {
        const res = await ste.hunt(ActCst.REGISTER_MYSTERY, { dat: body })
        const ok = res?.cstBit?.idx !== 'register-mystery-err'
        return jsonResponse(ok ? 200 : 422, { ok, result: res?.cstBit })
    }

    if (method === 'POST' && pathname === '/api/cast/seal') {
        const res = await ste.hunt(ActCst.SEAL_CAST_SNAPSHOT, {})
        return jsonResponse(200, { ok: true, result: res?.cstBit })
    }

    if (method === 'POST' && pathname === '/api/cast/beliefs') {
        const res = await ste.hunt(ActCst.UPDATE_BELIEF_RECORD, { dat: body })
        const ok = res?.cstBit?.idx !== 'update-belief-record-err'
        return jsonResponse(ok ? 200 : 422, { ok, result: res?.cstBit })
    }

    if (method === 'POST' && pathname === '/api/cast/horizon') {
        const res = await ste.hunt(ActCst.OVERRIDE_HORIZON, { dat: body })
        const ok = res?.cstBit?.idx !== 'override-horizon-err'
        return jsonResponse(ok ? 200 : 422, { ok, result: res?.cstBit })
    }

    // ---- /api/airlock/* routes ----
    if (method === 'POST' && pathname === '/api/airlock/compile') {
        const res = await ste.hunt(ActAir.COMPILE_ACTOR_CONTEXT, {
            dat: body,
        })
        return jsonResponse(200, { ok: true, result: res?.airBit })
    }

    if (method === 'POST' && pathname === '/api/airlock/lint') {
        const res = await ste.hunt(ActAir.LINT_SOMATIC_TURN, { dat: body })
        return jsonResponse(200, { ok: true, result: res?.airBit })
    }

    if (method === 'POST' && pathname === '/api/airlock/scan') {
        const res = await ste.hunt(ActAir.SCAN_EPISTEMIC_LEAK, { dat: body })
        return jsonResponse(200, { ok: true, result: res?.airBit })
    }

    if (method === 'POST' && pathname === '/api/airlock/transform') {
        const res = await ste.hunt(ActAir.TRANSFORM_FOR_OBSERVER, {
            dat: body,
        })
        return jsonResponse(200, { ok: true, result: res?.airBit })
    }

    if (method === 'GET' && pathname === '/api/airlock/violations') {
        const res = await ste.hunt(ActAir.READ_VIOLATIONS, {})
        return jsonResponse(200, { ok: true, result: res?.airBit })
    }

    // ---- /api/scene/:sceneId/* routes ----
    const sceneMatch = pathname.match(
        /^\/api\/scene\/([^/]+)\/(start|step|state|horizon|teardown)$/,
    )
    if (sceneMatch) {
        const sceneId = sanitizeSceneId(decodeURIComponent(sceneMatch[1]))
        const sub = sceneMatch[2]

        if (sub === 'start' && method === 'POST') {
            const res = await ste.hunt(ActCnd.START_SCENE_CONDUCTOR, {
                dat: { ...body, sceneId },
            })
            const ok = res?.cndBit?.idx !== 'start-scene-err'
            return jsonResponse(ok ? 200 : 422, { ok, result: res?.cndBit })
        }

        if (sub === 'step' && method === 'POST') {
            const res = await ste.hunt(ActCnd.STEP_SCENE_TURN, {
                dat: { ...body, sceneId },
            })
            const errCode = res?.cndBit?.dat?.code
            const status =
                errCode === 'EPOCH_CONFLICT'
                    ? 409
                    : res?.cndBit?.idx === 'step-scene-err'
                      ? 422
                      : 200
            return jsonResponse(status, {
                ok: status === 200,
                result: res?.cndBit,
            })
        }

        if (sub === 'state' && method === 'GET') {
            const res = await ste.hunt(ActCnd.READ_SCENE, { src: sceneId })
            const ok = res?.cndBit?.idx !== 'read-scene-err'
            return jsonResponse(ok ? 200 : 404, { ok, result: res?.cndBit })
        }

        if (sub === 'horizon' && method === 'POST') {
            const res = await ste.hunt(ActCst.OVERRIDE_HORIZON, { dat: body })
            const ok = res?.cstBit?.idx !== 'override-horizon-err'
            return jsonResponse(ok ? 200 : 422, { ok, result: res?.cstBit })
        }

        if (sub === 'teardown' && method === 'POST') {
            const res = await ste.hunt(ActCnd.CLOSE_SCENE_CONDUCTOR, {
                src: sceneId,
                dat: { ...body, sceneId },
            })
            const ok = res?.cndBit?.idx !== 'close-scene-err'
            return jsonResponse(ok ? 200 : 422, { ok, result: res?.cndBit })
        }
    }

    return jsonResponse(404, {
        ok: false,
        code: 'ROUTE_NOT_FOUND',
        wireVersion: SPOKE3_WIRE_VERSION,
        detail: `No Spoke 3 route for ${method} ${pathname}`,
    })
}

const encodeWsTextFrame = (text: string): Uint8Array => {
    const payload = new TextEncoder().encode(text)
    const len = payload.length
    if (len < 126) {
        const frame = new Uint8Array(2 + len)
        frame[0] = 0x81
        frame[1] = len
        frame.set(payload, 2)
        return frame
    }
    if (len < 65536) {
        const frame = new Uint8Array(4 + len)
        frame[0] = 0x81
        frame[1] = 126
        frame[2] = (len >>> 8) & 0xff
        frame[3] = len & 0xff
        frame.set(payload, 4)
        return frame
    }
    const frame = new Uint8Array(10 + len)
    frame[0] = 0x81
    frame[1] = 127
    const view = new DataView(frame.buffer)
    view.setUint32(2, Math.floor(len / 0x100000000), false)
    view.setUint32(6, len >>> 0, false)
    frame.set(payload, 10)
    return frame
}

interface ScrimmedWsClient {
    socket: any
    sceneId: string
    role: Spoke3ClearanceRole
    observerId?: string
}

/**
 * Lazy-imported Node loopback HTTP + RFC 6455 WebSocket host factory.
 * Keeps top-level imports 100% V8-portable while supporting live TCP/WS testing on 127.0.0.1.
 */
export const createDefaultNodeFocusLoopbackFactory: Spoke3LoopbackServerFactory =
    async ({ host, port, handleHttp }) => {
        const httpMod = await import('node:http')
        const cryptoMod = await import('node:crypto')
        const clients = new Set<ScrimmedWsClient>()

        const server = httpMod.createServer((req, res) => {
            const chunks: Uint8Array[] = []
            req.on('data', (chunk: Uint8Array) => chunks.push(chunk))
            req.on('end', () => {
                const totalLen = chunks.reduce((s, c) => s + c.length, 0)
                const merged = new Uint8Array(totalLen)
                let off = 0
                for (const c of chunks) {
                    merged.set(c, off)
                    off += c.length
                }
                const bodyText = new TextDecoder().decode(merged)
                const flatHeaders: Record<string, string | undefined> = {}
                for (const [k, v] of Object.entries(req.headers)) {
                    flatHeaders[k] = Array.isArray(v) ? v.join(',') : v
                }

                void handleHttp({
                    method: req.method || 'GET',
                    url: req.url || '/',
                    headers: flatHeaders,
                    bodyText,
                })
                    .then((out) => {
                        res.writeHead(out.status, out.headers)
                        res.end(JSON.stringify(out.body))
                    })
                    .catch((err) => {
                        res.writeHead(500, NO_STORE_HEADERS)
                        res.end(
                            JSON.stringify({
                                ok: false,
                                code: 'LOOPBACK_INTERNAL_ERROR',
                                detail: String(err?.message ?? err),
                            }),
                        )
                    })
            })
        })

        server.on('upgrade', (req, socket) => {
            const { pathname, queryString } = splitUrl(req.url || '/')
            const wsMatch = pathname.match(/^\/api\/scene\/([^/]+)\/ws$/)
            const wsKey = req.headers['sec-websocket-key']

            if (!wsMatch || typeof wsKey !== 'string') {
                socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
                socket.destroy()
                return
            }

            const credCheck = scanQueryStringForCredentials(queryString)
            if ('key' in credCheck) {
                socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
                socket.destroy()
                return
            }

            const sceneId = sanitizeSceneId(decodeURIComponent(wsMatch[1]))
            const rawRole = (
                parseQueryParam(queryString, 'role') ??
                String(req.headers['x-clearance-role'] ?? 'ACTOR_VIEW')
            ).toUpperCase()
            const role: Spoke3ClearanceRole =
                rawRole === 'GM_ROOT' ? 'GM_ROOT' : 'ACTOR_VIEW'
            const observerId =
                parseQueryParam(queryString, 'observerId') ??
                (typeof req.headers['x-observer-id'] === 'string'
                    ? req.headers['x-observer-id']
                    : undefined)

            const accept = cryptoMod
                .createHash('sha1')
                .update(wsKey + WS_GUID)
                .digest('base64')

            socket.write(
                'HTTP/1.1 101 Switching Protocols\r\n' +
                    'Upgrade: websocket\r\n' +
                    'Connection: Upgrade\r\n' +
                    `Sec-WebSocket-Accept: ${accept}\r\n` +
                    `X-Spoke3-Role: ${role}\r\n\r\n`,
            )

            const client: ScrimmedWsClient = {
                socket,
                sceneId,
                role,
                observerId,
            }
            clients.add(client)

            const remove = () => {
                clients.delete(client)
            }
            socket.on('close', remove)
            socket.on('end', remove)
            socket.on('error', remove)
        })

        await new Promise<void>((resolve, reject) => {
            server.once('error', reject)
            server.listen(port, host, () => {
                server.removeListener('error', reject)
                resolve()
            })
        })

        const addr = server.address()
        const boundPort = addr && typeof addr === 'object' ? addr.port : port

        const handle: Spoke3LoopbackHandle = {
            host,
            port: boundPort,
            baseUrl: `http://${host}:${boundPort}`,
            wsBaseUrl: `ws://${host}:${boundPort}`,
            broadcastTurn: (
                sceneId: string,
                turnRecord: TurnRecord,
                fencingEpoch?: number,
            ): number => {
                const targetScene = sanitizeSceneId(sceneId)
                let sent = 0
                for (const c of clients) {
                    if (c.sceneId !== targetScene) continue
                    const scrimmed = formatRoleScrimmedTurn({
                        role: c.role,
                        sceneId: targetScene,
                        observerId: c.observerId,
                        turnRecord,
                        fencingEpoch,
                    })
                    const frame = encodeWsTextFrame(JSON.stringify(scrimmed))
                    try {
                        c.socket.write(frame)
                        sent += 1
                    } catch {
                        clients.delete(c)
                    }
                }
                return sent
            },
            getConnectedSocketCount: (sceneId?: string): number => {
                if (!sceneId) return clients.size
                const target = sanitizeSceneId(sceneId)
                let count = 0
                for (const c of clients) {
                    if (c.sceneId === target) count += 1
                }
                return count
            },
            close: async (): Promise<void> => {
                for (const c of clients) {
                    try {
                        c.socket.destroy()
                    } catch {
                        // Ignore teardown socket errors
                    }
                }
                clients.clear()
                await new Promise<void>((resolve) => {
                    server.close(() => resolve())
                })
            },
        }

        return handle
    }

export const startLoopbackSpoke = async (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): Promise<SpokeModel> => {
    const host =
        typeof bal?.dat?.host === 'string' && bal.dat.host.trim().length > 0
            ? bal.dat.host.trim()
            : cpy.loopbackHost || DEFAULT_SPOKE3_LOOPBACK_HOST
    const port =
        typeof bal?.dat?.port === 'number' && Number.isInteger(bal.dat.port)
            ? bal.dat.port
            : DEFAULT_SPOKE3_LOOPBACK_PORT
    const factory: Spoke3LoopbackServerFactory =
        bal?.dat?.serverFactory ?? createDefaultNodeFocusLoopbackFactory

    if (activeLoopbackHandle) {
        await activeLoopbackHandle.close()
        activeLoopbackHandle = null
    }

    const handle = await factory({
        host,
        port,
        handleHttp: (req) => handleSpoke3LoopbackRequest(ste as State, req),
    })

    activeLoopbackHandle = handle
    cpy.loopbackRunning = true
    cpy.loopbackHost = handle.host
    cpy.loopbackPort = handle.port
    syncSpokeSlice(cpy, ste)

    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'start-loopback-spoke',
                src: handle.baseUrl,
                val: handle.port,
                dat: {
                    host: handle.host,
                    port: handle.port,
                    baseUrl: handle.baseUrl,
                    wsBaseUrl: handle.wsBaseUrl,
                },
            },
        })
    }
    return cpy
}

export const stopLoopbackSpoke = async (
    cpy: SpokeModel,
    bal: SpokeBit,
    ste?: State,
): Promise<SpokeModel> => {
    if (activeLoopbackHandle) {
        await activeLoopbackHandle.close()
        activeLoopbackHandle = null
    }
    cpy.loopbackRunning = false
    syncSpokeSlice(cpy, ste)

    if (bal?.slv) {
        bal.slv({
            spkBit: {
                idx: 'stop-loopback-spoke',
                src: 'OFFLINE',
                val: 0,
                dat: { loopbackRunning: false },
            },
        })
    }
    return cpy
}
