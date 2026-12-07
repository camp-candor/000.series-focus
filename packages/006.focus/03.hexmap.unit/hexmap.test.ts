import { describe, it, expect, beforeEach } from 'vitest'
import sim, { ActFoc, ActHex } from '../hunt.js'
import {
    hasLineOfSight,
    hexDistance,
    packAxial,
    resolveFacingCone,
    unpackAxial,
} from './buz/geometry.buzz.js'

describe('03.hexmap.unit -- Synchronous Axial Hexmap Kernel', () => {
    beforeEach(async () => {
        await sim.hunt(ActHex.INIT_HEXMAP, { idx: 'hex-test', val: 512 })
    })

    it('packs and unpacks negative and positive axial coordinates losslessly', () => {
        const coords = [
            { q: 0, r: 0 },
            { q: -15, r: 12 },
            { q: 42, r: -37 },
            { q: -1024, r: -1024 },
        ]
        for (const c of coords) {
            const packed = packAxial(c.q, c.r)
            expect(packed).toBeGreaterThanOrEqual(0)
            expect(unpackAxial(packed)).toEqual(c)
        }
        expect(hexDistance({ q: 0, r: 0 }, { q: 2, r: -2 })).toBe(2)
        expect(hexDistance({ q: -2, r: 1 }, { q: 1, r: 1 })).toBe(3)
    })

    it('resolves three-tier facing cones deterministically (10000 / 2500 / 0 bp)', () => {
        const origin = packAxial(0, 0)
        // Facing East (sector 0)
        expect(resolveFacingCone(origin, 0, packAxial(2, 0)).facingConeBp).toBe(
            10000,
        ) // delta 0
        expect(
            resolveFacingCone(origin, 0, packAxial(2, -2)).facingConeBp,
        ).toBe(10000) // delta 1 (NE)
        expect(resolveFacingCone(origin, 0, packAxial(0, 2)).facingConeBp).toBe(
            10000,
        ) // delta 1 (SE)
        expect(
            resolveFacingCone(origin, 0, packAxial(0, -2)).facingConeBp,
        ).toBe(2500) // delta 2 (NW flank)
        expect(
            resolveFacingCone(origin, 0, packAxial(-2, 2)).facingConeBp,
        ).toBe(2500) // delta 2 (SW flank)
        expect(
            resolveFacingCone(origin, 0, packAxial(-2, 0)).facingConeBp,
        ).toBe(0) // delta 3 (blind spot)
    })

    it('guarantees optical LoS reciprocity and blocks sight through closed opaque portals', async () => {
        await sim.hunt(ActHex.CREATE_ROOM, {
            dat: { roomId: 'room_alpha', radius: 3, ambientCdB: 200 },
        })
        await sim.hunt(ActHex.UPSERT_PORTAL, {
            dat: {
                roomId: 'room_alpha',
                portalId: 'door_mid',
                aQ: 0,
                aR: 0,
                bQ: 1,
                bR: 0,
                state: 'CLOSED',
                opticalOpaqueWhenClosed: true,
                closedAcousticDampingCdB: 220,
            },
        })

        const roomRes = await sim.hunt(ActHex.READ_ROOM, { idx: 'room_alpha' })
        const room = roomRes.hexBit.dat.room

        const a = packAxial(0, 0)
        const b = packAxial(2, 0)
        const losAB = hasLineOfSight(room, a, b)
        const losBA = hasLineOfSight(room, b, a)
        expect(losAB.clear).toBe(false)
        expect(losBA.clear).toBe(false)
        expect(losAB.clear).toBe(losBA.clear)

        // Open the door and verify symmetric clear sightline
        await sim.hunt(ActHex.UPSERT_PORTAL, {
            dat: {
                roomId: 'room_alpha',
                portalId: 'door_mid',
                aQ: 0,
                aR: 0,
                bQ: 1,
                bR: 0,
                state: 'OPEN',
            },
        })
        const roomOpen = (
            await sim.hunt(ActHex.READ_ROOM, { idx: 'room_alpha' })
        ).hexBit.dat.room
        expect(hasLineOfSight(roomOpen, a, b).clear).toBe(true)
        expect(hasLineOfSight(roomOpen, b, a).clear).toBe(true)
    })

    it('computes deterministic paths and halts with BUDGET_EXCEEDED on workEnvelopeLimit overflow', async () => {
        await sim.hunt(ActHex.CREATE_ROOM, {
            dat: { roomId: 'room_wide', radius: 5 },
        })

        const run1 = await sim.hunt(ActHex.EVALUATE_PATH, {
            dat: {
                roomId: 'room_wide',
                startQ: -3,
                startR: 0,
                goalQ: 3,
                goalR: 0,
                seed: 'seed_42',
            },
        })
        const run2 = await sim.hunt(ActHex.EVALUATE_PATH, {
            dat: {
                roomId: 'room_wide',
                startQ: -3,
                startR: 0,
                goalQ: 3,
                goalR: 0,
                seed: 'seed_42',
            },
        })
        expect(run1.hexBit.dat.ok).toBe(true)
        expect(run1.hexBit.dat.path).toEqual(run2.hexBit.dat.path)

        const budgetFail = await sim.hunt(ActHex.EVALUATE_PATH, {
            dat: {
                roomId: 'room_wide',
                startQ: -4,
                startR: 0,
                goalQ: 4,
                goalR: 0,
                seed: 'seed_42',
                workEnvelopeLimit: 3,
            },
        })
        expect(budgetFail.hexBit.dat.ok).toBe(false)
        expect(budgetFail.hexBit.dat.reason).toBe('BUDGET_EXCEEDED')
    })

    it('filters acoustic eavesdropping through damped portals against ambientCdB floor', async () => {
        await sim.hunt(ActHex.CREATE_ROOM, {
            dat: {
                roomId: 'room_sound',
                ambientCdB: 200,
                stepAcousticLossCdB: 60,
                cells: [
                    { q: 0, r: 0, capacity: 2 },
                    { q: 1, r: 0, capacity: 2 },
                ],
            },
        })
        await sim.hunt(ActHex.UPSERT_PORTAL, {
            dat: {
                roomId: 'room_sound',
                portalId: 'wall_damped',
                aQ: 0,
                aR: 0,
                bQ: 1,
                bR: 0,
                state: 'CLOSED',
                opticalOpaqueWhenClosed: true,
                closedAcousticDampingCdB: 250,
            },
        })
        await sim.hunt(ActHex.PLACE_ACTOR, {
            dat: {
                roomId: 'room_sound',
                actorId: 'speaker_a',
                q: 0,
                r: 0,
                facing: 0,
            },
        })
        await sim.hunt(ActHex.PLACE_ACTOR, {
            dat: {
                roomId: 'room_sound',
                actorId: 'listener_b',
                q: 1,
                r: 0,
                facing: 3,
            },
        })

        // Whisper (400 cdB - 60 step - 250 wall = 90 <= 200 ambient): NOT heard and NOT seen
        const quietSweep = await sim.hunt(ActHex.EVALUATE_WITNESS_SWEEP, {
            dat: {
                roomId: 'room_sound',
                sourceActorId: 'speaker_a',
                vocalEnergyCdB: 400,
            },
        })
        expect(quietSweep.hexBit.dat.percepts).toEqual([])

        // Shout (700 cdB - 60 step - 250 wall = 390 > 200 ambient): heard acoustically, still optically blocked
        const loudSweep = await sim.hunt(ActHex.EVALUATE_WITNESS_SWEEP, {
            dat: {
                roomId: 'room_sound',
                sourceActorId: 'speaker_a',
                vocalEnergyCdB: 700,
            },
        })
        expect(loudSweep.hexBit.dat.percepts.length).toBe(1)
        expect(loudSweep.hexBit.dat.percepts[0].channel).toBe('ACOUSTIC')
        expect(loudSweep.hexBit.dat.percepts[0].signalCdB).toBe(390)
    })

    it('enforces single-cell crowding eviction without teleporting through solid walls', async () => {
        await sim.hunt(ActHex.CREATE_ROOM, {
            dat: {
                roomId: 'room_crowd',
                cells: [
                    { q: 0, r: 0, capacity: 1 },
                    { q: 1, r: 0, capacity: 1 },
                    { q: 2, r: 0, capacity: 1 },
                ],
            },
        })
        await sim.hunt(ActHex.PLACE_ACTOR, {
            dat: {
                roomId: 'room_crowd',
                actorId: 'actor_a',
                q: 0,
                r: 0,
                facing: 0,
            },
        })
        await sim.hunt(ActHex.PLACE_ACTOR, {
            dat: {
                roomId: 'room_crowd',
                actorId: 'actor_b',
                q: 1,
                r: 0,
                facing: 3,
            },
        })

        // Seal (1,0) <-> (2,0) with a solid wall so victim actor_b can only be displaced to (0,0) or rejected
        await sim.hunt(ActHex.UPSERT_PORTAL, {
            dat: {
                roomId: 'room_crowd',
                portalId: 'solid_east',
                aQ: 1,
                aR: 0,
                bQ: 2,
                bR: 0,
                solidWall: true,
                state: 'LOCKED',
            },
        })

        // Moving actor_a into (1,0) displaces actor_b into connected (0,0) instead of teleporting across solid_east to (2,0)
        const moveRes = await sim.hunt(ActHex.ADJUDICATE_MOVE_INTENT, {
            dat: {
                roomId: 'room_crowd',
                actorId: 'actor_a',
                targetQ: 1,
                targetR: 0,
                seed: 'seed_1',
            },
        })
        expect(moveRes.hexBit.dat.ok).toBe(true)
        expect(moveRes.hexBit.dat.displaced).toBeTruthy()
        expect(moveRes.hexBit.dat.displaced.actorId).toBe('actor_b')
        expect(moveRes.hexBit.dat.displaced.toCell).toBe(packAxial(0, 0))
        expect(moveRes.hexBit.dat.displaced.toCell).not.toBe(packAxial(2, 0))
    })

    it('syncs active focus pointers in 00.focus.unit to packed hex coordinates', async () => {
        const syncRes = await sim.hunt(ActFoc.SYNC_FOCUS_HEX, {
            dat: {
                actorId: 'actor_a',
                roomId: 'room_alpha',
                q: 2,
                r: -1,
                facing: 1,
            },
        })
        expect(syncRes.focBit.dat.ok).toBe(true)
        expect(syncRes.focBit.dat.pointer.packedCell).toBe(packAxial(2, -1))
        expect(syncRes.focBit.dat.pointer.facing).toBe(1)
    })
})
