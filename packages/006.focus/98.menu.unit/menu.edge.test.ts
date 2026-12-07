import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import sim from '../hunt.js'
import * as ActMnu from './menu.action.js'
import {
    OPEN_CHOICE,
    OPEN_INPUT,
    UPDATE_CONSOLE,
    UPDATE_GRID,
} from './buz/menu.helper.js'
import {
    DEFAULT_LOCAL_WORKER_URL,
    resolveEdgeBaseUrl,
    resolveEdgeWsUrl,
    setActiveTargetMode,
} from './buz/menu.edge.js'

describe('98.menu.unit -- Phase 10 Edge Switchboard Submenu', () => {
    const originalEnv = { ...process.env }
    let consoleLines: string[] = []
    let choiceQueue: string[] = []
    let inputQueue: string[] = []
    let meshNets: any[] = []

    beforeEach(() => {
        consoleLines = []
        choiceQueue = []
        inputQueue = []
        meshNets = []
        delete (globalThis as any).agentBaseUrl
        delete (globalThis as any).packageBaseUrl
        delete (globalThis as any).focusTargetMode
        delete (globalThis as any).focusSceneWs
        delete process.env.LIVE_WORKER_URL
        delete process.env.WORKER_URL
        delete process.env.STAGING_URL

        ;(globalThis as any).LIBRARY = {
            hunt: vi.fn(async (action: string, bale: any = {}) => {
                if (action === UPDATE_GRID) {
                    return {
                        grdBit: {
                            dat: {
                                left: '0%',
                                top: '33%',
                                width: '33%',
                                height: '67%',
                            },
                        },
                    }
                }
                if (action === UPDATE_CONSOLE) {
                    consoleLines.push(String(bale.src ?? ''))
                    return { cnsBit: { idx: 'ok' } }
                }
                if (action === OPEN_CHOICE) {
                    meshNets.push(bale.net)
                    return { chcBit: { src: choiceQueue.shift() ?? '' } }
                }
                if (action === OPEN_INPUT) {
                    meshNets.push(bale.net)
                    return {
                        putBit: {
                            src: inputQueue.shift() ?? bale.src ?? '',
                            val: 1,
                        },
                    }
                }
                return {}
            }),
        }
    })

    afterEach(() => {
        delete (globalThis as any).LIBRARY
        delete (globalThis as any).agentBaseUrl
        delete (globalThis as any).packageBaseUrl
        delete (globalThis as any).focusTargetMode
        delete (globalThis as any).focusSceneWs
        process.env = { ...originalEnv }
    })

    it('resolves the 4-tier never-cache URL cascade and derives ws:// vs wss:// dynamically', () => {
        expect(resolveEdgeBaseUrl()).toBe(DEFAULT_LOCAL_WORKER_URL)
        expect(resolveEdgeWsUrl()).toBe('ws://127.0.0.1:8787')

        process.env.LIVE_WORKER_URL = 'https://staging.example.workers.dev///'
        expect(resolveEdgeBaseUrl()).toBe('https://staging.example.workers.dev')
        expect(resolveEdgeWsUrl()).toBe('wss://staging.example.workers.dev')

        ;(globalThis as any).packageBaseUrl = 'https://pkg.example.workers.dev/'
        expect(resolveEdgeBaseUrl()).toBe('https://pkg.example.workers.dev')

        ;(globalThis as any).agentBaseUrl = 'http://127.0.0.1:8787/'
        expect(resolveEdgeBaseUrl()).toBe('http://127.0.0.1:8787')
        expect(resolveEdgeWsUrl()).toBe('ws://127.0.0.1:8787')

        setActiveTargetMode(
            'REMOTE_EDGE_WORKER',
            'https://edge.example.workers.dev/',
        )
        expect(resolveEdgeBaseUrl()).toBe('https://edge.example.workers.dev')
        expect(resolveEdgeWsUrl()).toBe('wss://edge.example.workers.dev')
    })

    it('drives remote health probe, scene start, step, and teardown with mesh-anchored 7-bit ASCII logs', async () => {
        const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
            const u = String(url)
            if (u.endsWith('/health')) {
                return new Response(JSON.stringify({ status: 'healthy' }), {
                    status: 200,
                })
            }
            if (u.endsWith('/start')) {
                return new Response(
                    JSON.stringify({ ok: true, fencingEpoch: 1 }),
                    { status: 200 },
                )
            }
            if (u.endsWith('/step')) {
                return new Response(
                    JSON.stringify({
                        ok: true,
                        fencingEpoch: 2,
                        entry: { seq: 1 },
                    }),
                    { status: 200 },
                )
            }
            return new Response(JSON.stringify({ ok: true, wiped: true }), {
                status: 200,
            })
        })

        choiceQueue = ['Probe Edge Health']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { fetchImpl: mockFetch },
        })

        choiceQueue = ['Start Edge Scene']
        inputQueue = ['scene_edge_01', 'room_alpha']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { fetchImpl: mockFetch },
        })

        choiceQueue = ['Step Edge Turn']
        inputQueue = ['scene_edge_01', 'actor_alpha', 'Check the rail.', '1']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { fetchImpl: mockFetch },
        })

        choiceQueue = ['Teardown Edge Scene', 'YES - WIPE EDGE SCENE STORAGE']
        inputQueue = ['scene_edge_01']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { fetchImpl: mockFetch },
        })

        expect(
            consoleLines.some((l) => l.includes('>> [HEALTH] [OK] HTTP 200')),
        ).toBe(true)
        expect(
            consoleLines.some((l) => l.includes('>> [EDGE:START] [OK]')),
        ).toBe(true)
        expect(
            consoleLines.some((l) => l.includes('>> [EDGE:STEP] [OK] seq=1')),
        ).toBe(true)
        expect(
            consoleLines.some((l) => l.includes('>> [EDGE:TEARDOWN] [OK]')),
        ).toBe(true)
        expect(meshNets.every((net) => Boolean(net))).toBe(true)
        expect(consoleLines.every((l) => !/[^\x00-\x7F]/.test(l))).toBe(true)
    })

    it('enforces idempotent single-socket guard on Attach and Detach Scene WebSocket', async () => {
        const closedSockets: string[] = []
        class MockWebSocket {
            url: string
            onopen: any
            onmessage: any
            onerror: any
            onclose: any
            constructor(url: string) {
                this.url = url
            }
            close() {
                closedSockets.push(this.url)
            }
        }

        // First attach (GM_ROOT)
        choiceQueue = ['Attach Scene WebSocket', 'GM_ROOT']
        inputQueue = ['scene_edge_01']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { WebSocketCtor: MockWebSocket },
        })
        expect((globalThis as any).focusSceneWs).toBeInstanceOf(MockWebSocket)

        // Second attach (ACTOR_VIEW) must close the prior socket automatically
        choiceQueue = ['Attach Scene WebSocket', 'ACTOR_VIEW']
        inputQueue = ['scene_edge_01', 'actor_beta']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { WebSocketCtor: MockWebSocket },
        })
        expect(closedSockets.length).toBe(1)
        expect(String((globalThis as any).focusSceneWs.url)).toContain(
            'role=ACTOR_VIEW',
        )
        expect(String((globalThis as any).focusSceneWs.url)).toContain(
            'actorId=actor_beta',
        )

        // Detach closes and clears handle
        choiceQueue = ['Detach Scene WebSocket']
        await sim.hunt(ActMnu.EDGE_MENU, {
            val: 1,
            dat: { WebSocketCtor: MockWebSocket },
        })
        expect(closedSockets.length).toBe(2)
        expect((globalThis as any).focusSceneWs).toBeNull()
    })
})
