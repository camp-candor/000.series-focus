/* eslint-disable */
import * as ActMnu from '../menu.action.js'
import { EpistemicHorizonEnum } from '../../02.cast.unit/fce/belief.interface.js'
import type { MenuModel } from '../menu.model.js'
import type MenuBit from '../fce/menu.bit.js'
import type State from '../../99.core/state.js'
import {
    logConsole,
    logLines,
    openChoicePanel,
    openInputPanel,
    toAscii7,
} from './menu.helper.js'

const BACK_LABEL = 'FOCUS MENU'
export const DEFAULT_LOCAL_WORKER_URL = 'http://127.0.0.1:8787'

export type FocusTargetMode =
    'LOCAL_UNIT_ENGINE' | 'LOCAL_WORKER_8787' | 'REMOTE_EDGE_WORKER'

const stripTrailingSlashes = (url: string): string =>
    url.trim().replace(/\/+$/, '')

/**
 * Never-Cache 4-Tier URL Resolution Cascade:
 *   Tier 1: (globalThis as any).agentBaseUrl
 *   Tier 2: (globalThis as any).packageBaseUrl
 *   Tier 3: process.env.LIVE_WORKER_URL | WORKER_URL | STAGING_URL
 *   Tier 4: http://127.0.0.1:8787
 */
export const resolveEdgeBaseUrl = (): string => {
    const g = globalThis as any
    if (
        typeof g.agentBaseUrl === 'string' &&
        g.agentBaseUrl.trim().length > 0
    ) {
        return stripTrailingSlashes(g.agentBaseUrl)
    }
    if (
        typeof g.packageBaseUrl === 'string' &&
        g.packageBaseUrl.trim().length > 0
    ) {
        return stripTrailingSlashes(g.packageBaseUrl)
    }
    const envUrl =
        process.env.LIVE_WORKER_URL ||
        process.env.WORKER_URL ||
        process.env.STAGING_URL ||
        ''
    if (envUrl.trim().length > 0) {
        return stripTrailingSlashes(envUrl)
    }
    return DEFAULT_LOCAL_WORKER_URL
}

/**
 * Derives ws:// or wss:// dynamically from resolveEdgeBaseUrl().
 */
export const resolveEdgeWsUrl = (): string => {
    const base = resolveEdgeBaseUrl()
    if (base.startsWith('https://')) {
        return `wss://${base.slice('https://'.length)}`
    }
    if (base.startsWith('http://')) {
        return `ws://${base.slice('http://'.length)}`
    }
    return base
}

export const getActiveTargetMode = (): FocusTargetMode => {
    const g = globalThis as any
    if (g.focusTargetMode === 'LOCAL_UNIT_ENGINE') return 'LOCAL_UNIT_ENGINE'
    if (g.focusTargetMode === 'REMOTE_EDGE_WORKER') return 'REMOTE_EDGE_WORKER'
    if (g.focusTargetMode === 'LOCAL_WORKER_8787') return 'LOCAL_WORKER_8787'
    const base = resolveEdgeBaseUrl()
    return base.includes('127.0.0.1') || base.includes('localhost')
        ? 'LOCAL_WORKER_8787'
        : 'REMOTE_EDGE_WORKER'
}

export const setActiveTargetMode = (
    mode: FocusTargetMode,
    remoteUrl?: string,
): { mode: FocusTargetMode; baseUrl: string; wsUrl: string } => {
    const g = globalThis as any
    g.focusTargetMode = mode
    if (mode === 'LOCAL_WORKER_8787') {
        g.agentBaseUrl = DEFAULT_LOCAL_WORKER_URL
    } else if (mode === 'REMOTE_EDGE_WORKER') {
        if (remoteUrl && remoteUrl.trim().length > 0) {
            g.agentBaseUrl = stripTrailingSlashes(remoteUrl)
        } else {
            delete g.agentBaseUrl
        }
    } else {
        g.agentBaseUrl = DEFAULT_LOCAL_WORKER_URL
    }
    return {
        mode,
        baseUrl: resolveEdgeBaseUrl(),
        wsUrl: resolveEdgeWsUrl(),
    }
}

const getFetchImpl = (bal?: MenuBit): typeof fetch =>
    (bal as any)?.dat?.fetchImpl || globalThis.fetch

const getWsCtor = (bal?: MenuBit): any =>
    (bal as any)?.dat?.WebSocketCtor || (globalThis as any).WebSocket

export const detachSceneWebSocket = async (): Promise<boolean> => {
    const g = globalThis as any
    const existing = g.focusSceneWs
    if (!existing) {
        await logConsole(':: [WS] No active scene WebSocket attached.')
        return false
    }
    try {
        existing.close(1000, 'Operator detached')
    } catch {}
    g.focusSceneWs = null
    await logConsole('>> [WS] Detached active scene WebSocket.')
    return true
}

export const attachSceneWebSocket = async (
    sceneId: string,
    role: 'GM_ROOT' | 'ACTOR_VIEW',
    actorId: string,
    bal?: MenuBit,
): Promise<{ ok: boolean; url: string }> => {
    const g = globalThis as any
    // Idempotent Single-Socket Guard: tear down any prior handle before dialing
    if (g.focusSceneWs) {
        try {
            g.focusSceneWs.close(1000, 'Reattaching scene WebSocket')
        } catch {}
        g.focusSceneWs = null
    }

    const WsCtor = getWsCtor(bal)
    const params = new URLSearchParams({
        role,
        clientId: `tui_${Date.now()}`,
    })
    if (role === 'ACTOR_VIEW' && actorId) {
        params.set('actorId', actorId)
    }
    const wsUrl = `${resolveEdgeWsUrl()}/api/scene/${encodeURIComponent(sceneId)}/ws?${params.toString()}`

    if (typeof WsCtor !== 'function') {
        await logConsole(
            '>> [FAIL] WebSocket runtime is unavailable in this Node environment.',
        )
        return { ok: false, url: wsUrl }
    }

    try {
        const ws = new WsCtor(wsUrl)
        g.focusSceneWs = ws

        ws.onopen = () => {
            void logConsole(
                `>> [WS:OPEN] ${role} (${actorId || 'GM'}) -> ${wsUrl}`,
            )
        }
        ws.onmessage = (event: any) => {
            const raw =
                typeof event?.data === 'string'
                    ? event.data
                    : String(event?.data ?? '')
            void logConsole(`:: [WS:FRAME] ${toAscii7(raw).slice(0, 180)}`)
        }
        ws.onerror = () => {
            void logConsole(`>> [WS:ERR] Transport error on ${sceneId}`)
        }
        ws.onclose = () => {
            if (g.focusSceneWs === ws) {
                g.focusSceneWs = null
            }
            void logConsole(`:: [WS:CLOSED] Disconnected from ${sceneId}`)
        }

        return { ok: true, url: wsUrl }
    } catch (err: any) {
        await logConsole(
            `>> [FAIL] WS attach failed: ${toAscii7(err?.message || 'unknown')}`,
        )
        return { ok: false, url: wsUrl }
    }
}

const edgeJsonFetch = async (
    fetchFn: typeof fetch,
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
): Promise<{
    ok: boolean
    status: number
    latencyMs: number
    data: any
    url: string
}> => {
    const url = `${resolveEdgeBaseUrl()}${path}`
    const started = Date.now()
    try {
        const res = await fetchFn(url, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body ? { body: JSON.stringify(body) } : {}),
        })
        const latencyMs = Date.now() - started
        const data = await res.json().catch(() => ({}))
        return { ok: res.ok, status: res.status, latencyMs, data, url }
    } catch (err: any) {
        return {
            ok: false,
            status: 0,
            latencyMs: Date.now() - started,
            data: { error: toAscii7(err?.message || 'network failure') },
            url,
        }
    }
}

export const edgeMenu = async (cpy: MenuModel, bal: MenuBit, ste: State) => {
    const activeMode = getActiveTargetMode()
    await logLines([
        '--- 10.EDGE SWITCHBOARD SUBMENU ---',
        `:: TARGET=[${activeMode}] | HTTP=${resolveEdgeBaseUrl()} | WS=${resolveEdgeWsUrl()}`,
    ])

    const lst = [
        'Toggle Target Mode',
        'Probe Edge Health',
        'Start Edge Scene',
        'Step Edge Turn',
        'Override Edge Horizon',
        'Inspect Edge Scene State',
        'Teardown Edge Scene',
        'Attach Scene WebSocket',
        'Detach Scene WebSocket',
        BACK_LABEL,
    ]

    const src = await openChoicePanel(lst)
    const fetchFn = getFetchImpl(bal)

    switch (src) {
        case 'Toggle Target Mode': {
            const pick = await openChoicePanel([
                'LOCAL_UNIT_ENGINE',
                'LOCAL_WORKER_8787',
                'REMOTE_EDGE_WORKER',
                'CANCEL',
            ])
            if (!pick || pick === 'CANCEL') break

            let remoteUrl: string | undefined
            if (pick === 'REMOTE_EDGE_WORKER') {
                const urlRes = await openInputPanel(
                    'Remote Worker URL (https://...)',
                    process.env.STAGING_URL ||
                        process.env.LIVE_WORKER_URL ||
                        '',
                )
                if (urlRes.cancelled) break
                remoteUrl = urlRes.value
            }

            const updated = setActiveTargetMode(
                pick as FocusTargetMode,
                remoteUrl,
            )
            await logLines([
                `>> [SWITCHBOARD] Mode=${updated.mode}`,
                `:: HTTP=${updated.baseUrl} | WS=${updated.wsUrl}`,
            ])
            break
        }

        case 'Probe Edge Health': {
            const res = await edgeJsonFetch(fetchFn, 'GET', '/health')
            if (res.ok) {
                await logConsole(
                    `>> [HEALTH] [OK] HTTP ${res.status} (${res.latencyMs}ms) ${res.url}`,
                )
            } else {
                await logConsole(
                    `>> [HEALTH] [FAIL] HTTP ${res.status} (${res.latencyMs}ms) ${res.url} :: ${res.data?.error || 'unreachable'}`,
                )
            }
            break
        }

        case 'Start Edge Scene': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_edge_01')
            if (sceneRes.cancelled) break
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break

            const payload = {
                roomId: roomRes.value,
                snapshotHash: `h_root_${Date.now()}`,
                ambientCdB: 200,
                stepAcousticLossCdB: 60,
                cells: [
                    { q: 0, r: 0, capacity: 2 },
                    { q: 1, r: 0, capacity: 2 },
                ],
                actors: [
                    {
                        dossier: {
                            actorId: 'actor_alpha',
                            displayName: 'Actor actor_alpha',
                            surfaceWant: 'Hold composure',
                            actualWant: 'Protect secret',
                            somatic: {
                                availableArms: 2,
                                bannedKineticVerbs: ['sprint'],
                                visualAcuityBp: 10000,
                                auditoryThresholdCdB: 250,
                                vocalImpairmentFlag: false,
                            },
                            inventory: [],
                            voiceRail: {
                                registerTag: 'clipped',
                                idiolectTics: [],
                                bannedVocabulary: [],
                            },
                            escalationCeiling: {
                                maxTier: 3,
                                breakCondition: 'Exposure',
                            },
                            refusalVectors: [],
                        },
                        q: 0,
                        r: 0,
                        facing: 0,
                    },
                    {
                        dossier: {
                            actorId: 'actor_beta',
                            displayName: 'Actor actor_beta',
                            surfaceWant: 'Ask questions',
                            actualWant: 'Uncover truth',
                            somatic: {
                                availableArms: 2,
                                bannedKineticVerbs: ['vault'],
                                visualAcuityBp: 10000,
                                auditoryThresholdCdB: 250,
                                vocalImpairmentFlag: false,
                            },
                            inventory: [],
                            voiceRail: {
                                registerTag: 'inquisitive',
                                idiolectTics: [],
                                bannedVocabulary: [],
                            },
                            escalationCeiling: {
                                maxTier: 3,
                                breakCondition: 'Exposure',
                            },
                            refusalVectors: [],
                        },
                        q: 1,
                        r: 0,
                        facing: 3,
                    },
                ],
            }

            const res = await edgeJsonFetch(
                fetchFn,
                'POST',
                `/api/scene/${encodeURIComponent(sceneRes.value)}/start`,
                payload,
            )
            if (res.ok) {
                await logConsole(
                    `>> [EDGE:START] [OK] scene=${sceneRes.value} epoch=${res.data?.fencingEpoch} (${res.latencyMs}ms)`,
                )
            } else {
                await logConsole(
                    `>> [EDGE:START] [FAIL] HTTP ${res.status} :: ${res.data?.error || 'failed'}`,
                )
            }
            break
        }

        case 'Step Edge Turn': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_edge_01')
            if (sceneRes.cancelled) break
            const speakerRes = await openInputPanel(
                'Speaker Actor ID',
                'actor_alpha',
            )
            if (speakerRes.cancelled) break
            const speechRes = await openInputPanel(
                'Spoken Text',
                'Check the east rail.',
            )
            if (speechRes.cancelled) break
            const epochRes = await openInputPanel(
                'Expected Epoch (blank=auto)',
                '',
            )
            if (epochRes.cancelled) break

            const turnPayload: Record<string, unknown> = {
                turn: {
                    turnId: `edge_t_${Date.now()}`,
                    actorId: speakerRes.value,
                    spokenText: speechRes.value,
                    extractedMotorActions: [],
                    cameraParenthetical: 'hidden tension',
                    interlocutorPercept: 'gestures calmly',
                    vocalEnergyCdB: 500,
                },
            }
            if (epochRes.value.trim().length > 0) {
                turnPayload.expectedEpoch = Number(epochRes.value)
            }

            const res = await edgeJsonFetch(
                fetchFn,
                'POST',
                `/api/scene/${encodeURIComponent(sceneRes.value)}/step`,
                turnPayload,
            )
            if (res.ok) {
                const approxTokens = Math.ceil(speechRes.value.length / 4)
                await logConsole(
                    `>> [EDGE:STEP] [OK] seq=${res.data?.entry?.seq} epoch=${res.data?.fencingEpoch} tokens~=${approxTokens} (${res.latencyMs}ms)`,
                )
            } else {
                await logConsole(
                    `>> [EDGE:STEP] [FAIL] HTTP ${res.status} :: ${res.data?.error || res.data?.code || 'rejected'}`,
                )
            }
            break
        }

        case 'Override Edge Horizon': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_edge_01')
            if (sceneRes.cancelled) break
            const holderRes = await openInputPanel(
                'Holder Actor ID',
                'actor_alpha',
            )
            if (holderRes.cancelled) break
            const topicRes = await openInputPanel('Topic ID', 'topic_vault_key')
            if (topicRes.cancelled) break
            const horizonPick = await openChoicePanel([
                EpistemicHorizonEnum.TOTAL_IGNORANCE,
                EpistemicHorizonEnum.RUMOR_ONLY,
                EpistemicHorizonEnum.FALSE_BELIEF,
                EpistemicHorizonEnum.PARTIAL_FACT,
                EpistemicHorizonEnum.WITHHELD,
                EpistemicHorizonEnum.FACTUAL_WITNESS,
                'CANCEL',
            ])
            if (!horizonPick || horizonPick === 'CANCEL') break

            const res = await edgeJsonFetch(
                fetchFn,
                'POST',
                `/api/scene/${encodeURIComponent(sceneRes.value)}/horizon`,
                {
                    holderId: holderRes.value,
                    topicId: topicRes.value,
                    horizon: horizonPick,
                    proposition:
                        horizonPick === EpistemicHorizonEnum.TOTAL_IGNORANCE
                            ? ''
                            : 'Showrunner edge override',
                },
            )
            if (res.ok) {
                await logConsole(
                    `>> [EDGE:HORIZON] [OK] ${holderRes.value}/${topicRes.value} -> ${horizonPick} epoch=${res.data?.fencingEpoch}`,
                )
            } else {
                await logConsole(
                    `>> [EDGE:HORIZON] [FAIL] HTTP ${res.status} :: ${res.data?.error || 'failed'}`,
                )
            }
            break
        }

        case 'Inspect Edge Scene State': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_edge_01')
            if (sceneRes.cancelled) break
            const actorRes = await openInputPanel(
                'Scope Actor ID (blank=GM_ROOT)',
                '',
            )
            if (actorRes.cancelled) break

            const query =
                actorRes.value.trim().length > 0
                    ? `?actorId=${encodeURIComponent(actorRes.value.trim())}`
                    : ''
            const res = await edgeJsonFetch(
                fetchFn,
                'GET',
                `/api/scene/${encodeURIComponent(sceneRes.value)}/state${query}`,
            )
            if (res.ok) {
                const scope = res.data?.scope || 'UNINITIALIZED'
                const count =
                    res.data?.transcript?.length ??
                    res.data?.transcriptCount ??
                    0
                await logConsole(
                    `>> [EDGE:STATE] [OK] scope=${scope} init=${res.data?.initialized} transcript=${count} (${res.latencyMs}ms)`,
                )
            } else {
                await logConsole(
                    `>> [EDGE:STATE] [FAIL] HTTP ${res.status} :: ${res.data?.error || 'failed'}`,
                )
            }
            break
        }

        case 'Teardown Edge Scene': {
            const sceneRes = await openInputPanel(
                'Scene ID to teardown',
                'scene_edge_01',
            )
            if (sceneRes.cancelled) break
            const confirm = await openChoicePanel([
                'NO - KEEP EDGE SCENE',
                'YES - WIPE EDGE SCENE STORAGE',
            ])
            if (confirm !== 'YES - WIPE EDGE SCENE STORAGE') {
                await logConsole(':: [CANCEL] Edge scene teardown aborted.')
                break
            }

            const res = await edgeJsonFetch(
                fetchFn,
                'POST',
                `/api/scene/${encodeURIComponent(sceneRes.value)}/teardown`,
                { wipeStorage: true },
            )
            if (res.ok) {
                await logConsole(
                    `>> [EDGE:TEARDOWN] [OK] scene=${sceneRes.value} wiped=${res.data?.wiped} (${res.latencyMs}ms)`,
                )
            } else {
                await logConsole(
                    `>> [EDGE:TEARDOWN] [FAIL] HTTP ${res.status} :: ${res.data?.error || 'failed'}`,
                )
            }
            break
        }

        case 'Attach Scene WebSocket': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_edge_01')
            if (sceneRes.cancelled) break
            const rolePick = await openChoicePanel([
                'GM_ROOT',
                'ACTOR_VIEW',
                'CANCEL',
            ])
            if (!rolePick || rolePick === 'CANCEL') break
            let actorId = ''
            if (rolePick === 'ACTOR_VIEW') {
                const aRes = await openInputPanel(
                    'Viewer Actor ID',
                    'actor_beta',
                )
                if (aRes.cancelled) break
                actorId = aRes.value
            }
            await attachSceneWebSocket(
                sceneRes.value,
                rolePick as 'GM_ROOT' | 'ACTOR_VIEW',
                actorId,
                bal,
            )
            break
        }

        case 'Detach Scene WebSocket': {
            await detachSceneWebSocket()
            break
        }

        case BACK_LABEL:
        default:
            if (bal?.slv) bal.slv({ mnuBit: { idx: 'edge-menu-back' } })
            await ste.hunt(ActMnu.UPDATE_MENU, {})
            return cpy
    }

    if (bal?.slv) bal.slv({ mnuBit: { idx: 'edge-menu', src } })
    if ((bal as any)?.val !== 1) {
        setTimeout(() => {
            void ste.hunt(ActMnu.EDGE_MENU, {})
        }, 333)
    }
    return cpy
}
