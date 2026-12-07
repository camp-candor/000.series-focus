import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import sim, { ActCst, ActHex, ActAir, ActVbx, ActCnd } from '../hunt.js'
import * as ActMnu from './menu.action.js'
import {
    LEFT_PANE_GRID,
    OPEN_CHOICE,
    OPEN_INPUT,
    UPDATE_CONSOLE,
    UPDATE_GRID,
    openInputPanel,
} from './buz/menu.helper.js'

describe('98.menu.unit -- Phase 6 Blessed Terminal Submenus', () => {
    let consoleLines: string[] = []
    let choiceQueue: string[] = []
    let inputQueue: string[] = []
    let gridCalls: any[] = []
    let choiceNets: any[] = []

    beforeEach(async () => {
        consoleLines = []
        choiceQueue = []
        inputQueue = []
        gridCalls = []
        choiceNets = []

        ;(globalThis as any).LIBRARY = {
            hunt: vi.fn((action: string, bale: any = {}) => {
                // Mirror apps/995.library/995.library/hunt.ts resolver attachment
                // so any shared-bale reuse (e.g. LEFT_PANE_GRID) fails loudly.
                let slv!: (val: any) => void
                const promo = new Promise<any>((rslv) => {
                    slv = rslv
                })
                if (bale == null) bale = {}
                if (bale.slv == null) bale.slv = (val0: any) => slv(val0)

                let result: any = {}
                if (action === UPDATE_GRID) {
                    gridCalls.push(bale)
                    result = {
                        grdBit: {
                            dat: {
                                left: '0%',
                                top: '33%',
                                width: '33%',
                                height: '67%',
                            },
                        },
                    }
                } else if (action === UPDATE_CONSOLE) {
                    consoleLines.push(String(bale.src ?? ''))
                    result = { cnsBit: { idx: 'ok' } }
                } else if (action === OPEN_CHOICE) {
                    choiceNets.push(bale.net)
                    const next = choiceQueue.shift() ?? ''
                    result = { chcBit: { src: next } }
                } else if (action === OPEN_INPUT) {
                    choiceNets.push(bale.net)
                    const next = inputQueue.shift() ?? bale.src ?? ''
                    // Mirror 84.input.unit: ENTER submit emits val: 0
                    result = {
                        putBit: { idx: 'open-input', src: next, val: 0 },
                    }
                }

                bale.slv(result)
                return promo
            }),
        }

        await sim.hunt(ActCst.INIT_CAST, { idx: 'cast-m' })
        await sim.hunt(ActHex.INIT_HEXMAP, { idx: 'hex-m', val: 512 })
        await sim.hunt(ActAir.INIT_AIRLOCK, { idx: 'air-m' })
        await sim.hunt(ActVbx.INIT_VOICEBOX, { idx: 'vbx-m' })
        await sim.hunt(ActCnd.INIT_CONDUCTOR, { idx: 'cnd-m' })
    })

    afterEach(() => {
        delete (globalThis as any).LIBRARY
    })

    it('registers an actor and seals H_root via CAST_MENU with mesh-anchored panels and 7-bit ASCII', async () => {
        choiceQueue = ['Register Actor Dossier']
        inputQueue = ['actor_alpha', '2', 'sprint,vault']
        await sim.hunt(ActMnu.CAST_MENU, { val: 1 })

        choiceQueue = ['Seal Cast Snapshot H_root']
        await sim.hunt(ActMnu.CAST_MENU, { val: 1 })

        expect(
            consoleLines.some((l) =>
                l.includes('>> [OK] Registered actor=actor_alpha'),
            ),
        ).toBe(true)
        expect(consoleLines.some((l) => l.includes('>> [OK] H_root='))).toBe(
            true,
        )
        expect(choiceNets.every((net) => Boolean(net))).toBe(true)
        expect(consoleLines.every((l) => !/[^\x00-\x7F]/.test(l))).toBe(true)
    })

    it('creates a room, places an actor, and runs LoS probe via HEXMAP_MENU', async () => {
        choiceQueue = ['Create Room Lattice']
        inputQueue = ['room_alpha', '2', '200']
        await sim.hunt(ActMnu.HEXMAP_MENU, { val: 1 })

        choiceQueue = ['Place Actor On Hex']
        inputQueue = ['room_alpha', 'actor_alpha', '0', '0', '0']
        await sim.hunt(ActMnu.HEXMAP_MENU, { val: 1 })

        choiceQueue = ['Probe Optical LoS']
        inputQueue = ['room_alpha', '0,0', '1,0']
        await sim.hunt(ActMnu.HEXMAP_MENU, { val: 1 })

        expect(
            consoleLines.some((l) => l.includes('>> [OK] Room=room_alpha')),
        ).toBe(true)
        expect(
            consoleLines.some((l) =>
                l.includes('>> [LOS] (0,0)->(1,0) clear=true'),
            ),
        ).toBe(true)
    })

    it('runs dual-channel parenthetical split check via AIRLOCK_MENU', async () => {
        choiceQueue = [
            'Test Dual-Channel Parenthetical Split',
            '2500 (Oblique Flank)',
        ]
        inputQueue = ['actor_beta']
        await sim.hunt(ActMnu.AIRLOCK_MENU, { val: 1 })

        expect(
            consoleLines.some((l) =>
                l.includes('CameraParentheticalStripped=true'),
            ),
        ).toBe(true)
        expect(consoleLines.some((l) => l.includes('holding the ledger'))).toBe(
            true,
        )
    })

    it('starts a local scene, steps a turn, trips circuit breaker, and tears down via CONDUCTOR_MENU', async () => {
        choiceQueue = ['Start Local Scene']
        inputQueue = ['scene_01', 'room_alpha']
        await sim.hunt(ActMnu.CONDUCTOR_MENU, { val: 1 })

        choiceQueue = ['Step One Mediated Turn']
        inputQueue = [
            'scene_01',
            'actor_holder',
            'Check the scratched_brass latch.',
            '500',
        ]
        await sim.hunt(ActMnu.CONDUCTOR_MENU, { val: 1 })

        choiceQueue = ['Trigger Circuit-Breaker Halt Test']
        inputQueue = ['scene_01']
        await sim.hunt(ActMnu.CONDUCTOR_MENU, { val: 1 })

        choiceQueue = [
            'Close & Teardown Scene',
            'YES - DRAIN AND TEARDOWN SCENE',
        ]
        inputQueue = ['scene_01']
        await sim.hunt(ActMnu.CONDUCTOR_MENU, { val: 1 })

        expect(
            consoleLines.some((l) =>
                l.includes('>> [OK] Scene=scene_01 ACTIVE'),
            ),
        ).toBe(true)
        expect(consoleLines.some((l) => l.includes('>> [TURN] Seq=1'))).toBe(
            true,
        )
        expect(
            consoleLines.some((l) =>
                l.includes('THREE_CYCLE_DIVERGENCE_TRIPPED'),
            ),
        ).toBe(true)
        expect(
            consoleLines.some((l) =>
                l.includes('>> [OK] Scene=scene_01 CLOSED'),
            ),
        ).toBe(true)
    })

    it('accepts val: 0 input submits, cancels on val: -1, and never mutates LEFT_PANE_GRID', async () => {
        inputQueue = ['typed_actor']
        const submitted = await openInputPanel('Actor ID', 'fallback_actor')
        expect(submitted).toEqual({ cancelled: false, value: 'typed_actor' })

        inputQueue = ['']
        const defaulted = await openInputPanel('Actor ID', 'fallback_actor')
        expect(defaulted).toEqual({ cancelled: false, value: 'fallback_actor' })

        const origHunt = (globalThis as any).LIBRARY.hunt
        ;(globalThis as any).LIBRARY.hunt = vi.fn(
            async (action: string, bale: any = {}) => {
                if (action === OPEN_INPUT) {
                    return {
                        putBit: { idx: 'open-input-cancel', src: '', val: -1 },
                    }
                }
                return origHunt(action, bale)
            },
        )
        const cancelled = await openInputPanel('Actor ID', 'fallback_actor')
        expect(cancelled).toEqual({ cancelled: true, value: 'fallback_actor' })

        expect(gridCalls.length).toBeGreaterThanOrEqual(2)
        expect(new Set(gridCalls).size).toBe(gridCalls.length)
        expect('slv' in LEFT_PANE_GRID).toBe(false)
    })
})
