import type { HexmapModel } from '../hexmap.model.js'
import type HexmapBit from '../fce/hexmap.bit.js'
import type State from '../../99.core/state.js'
import type {
    ActorPlacement,
    FacingSector,
    HexCell,
    PackedAxialCell,
    PortalOccluder,
    PortalState,
    RoomLattice,
} from '../fce/hexmap.interface.js'
import {
    DEFAULT_WORK_ENVELOPE_LIMIT,
    computeSeedTieBreakDigest,
    evaluatePathPure,
    getPassableNeighbors,
    integerChordDistSq,
    packAxial,
    packEdgeKeyString,
    unpackAxial,
} from './geometry.buzz.js'

const addOccupancy = (
    room: RoomLattice,
    packedCell: PackedAxialCell,
    actorId: string,
): void => {
    const list = room.occupancy[packedCell] || []
    if (!list.includes(actorId)) {
        list.push(actorId)
        list.sort()
    }
    room.occupancy[packedCell] = list
}

const removeOccupancy = (
    room: RoomLattice,
    packedCell: PackedAxialCell,
    actorId: string,
): void => {
    const list = room.occupancy[packedCell]
    if (!list) return
    const next = list.filter((id) => id !== actorId)
    if (next.length === 0) {
        delete room.occupancy[packedCell]
    } else {
        room.occupancy[packedCell] = next
    }
}

/**
 * Budget-bounded outward Dijkstra displacement through OPEN, passable portals only.
 * Finds the nearest connected passable cell with available occupancy capacity so crowded
 * actors never teleport through solid walls or locked doors.
 */
export const resolveDisplacement = (
    room: RoomLattice,
    originCell: PackedAxialCell,
    displacedActorId: string,
    seed: string = 'default-seed',
    workEnvelopeLimit: number = DEFAULT_WORK_ENVELOPE_LIMIT,
):
    | { ok: true; destinationCell: PackedAxialCell; expandedCount: number }
    | {
          ok: false
          reason: 'NO_DISPLACEMENT_CELL' | 'BUDGET_EXCEEDED'
          expandedCount: number
      } => {
    const originCoord = unpackAxial(originCell)
    const bestCost = new Map<PackedAxialCell, number>([[originCell, 0]])
    const closed = new Set<PackedAxialCell>()
    const open: Array<{
        cell: PackedAxialCell
        cost: number
        chordSq: number
        digest: string
    }> = [
        {
            cell: originCell,
            cost: 0,
            chordSq: 0,
            digest: computeSeedTieBreakDigest(seed, originCell),
        },
    ]

    let expandedCount = 0

    while (open.length > 0) {
        open.sort((a, b) => {
            if (a.cost !== b.cost) return a.cost - b.cost
            if (a.chordSq !== b.chordSq) return a.chordSq - b.chordSq
            if (a.digest !== b.digest) return a.digest < b.digest ? -1 : 1
            return a.cell - b.cell
        })

        const current = open.shift()!
        if (closed.has(current.cell)) continue

        if (current.cell !== originCell) {
            const cellObj = room.cells[current.cell]
            if (cellObj && cellObj.passable) {
                const occupants = (room.occupancy[current.cell] || []).filter(
                    (id) => id !== displacedActorId,
                )
                if (occupants.length < cellObj.capacity) {
                    return {
                        ok: true,
                        destinationCell: current.cell,
                        expandedCount,
                    }
                }
            }
        }

        expandedCount += 1
        if (expandedCount > workEnvelopeLimit) {
            return { ok: false, reason: 'BUDGET_EXCEEDED', expandedCount }
        }

        closed.add(current.cell)

        for (const next of getPassableNeighbors(room, current.cell)) {
            if (closed.has(next)) continue
            const stepCost = Math.max(1, room.cells[next].traversalCost)
            const tentative = current.cost + stepCost
            const prevBest = bestCost.get(next)
            if (prevBest === undefined || tentative < prevBest) {
                bestCost.set(next, tentative)
                open.push({
                    cell: next,
                    cost: tentative,
                    chordSq: integerChordDistSq(unpackAxial(next), originCoord),
                    digest: computeSeedTieBreakDigest(seed, next),
                })
            }
        }
    }

    return { ok: false, reason: 'NO_DISPLACEMENT_CELL', expandedCount }
}

export const initHexmap = (cpy: HexmapModel, bal: HexmapBit, _ste?: State) => {
    cpy.idx = bal?.idx || 'hex00'
    cpy.rooms = {}
    cpy.workEnvelopeLimit =
        typeof bal?.val === 'number' && bal.val > 0
            ? Math.trunc(bal.val)
            : DEFAULT_WORK_ENVELOPE_LIMIT

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'init-hexmap',
                dat: {
                    ok: true,
                    idx: cpy.idx,
                    workEnvelopeLimit: cpy.workEnvelopeLimit,
                },
            },
        })
    }
    return cpy
}

export const createRoomLattice = (
    cpy: HexmapModel,
    bal: HexmapBit,
    _ste?: State,
) => {
    const dat = bal?.dat || {}
    const roomId: string = dat.roomId || bal?.idx || ''
    if (!roomId) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'create-room-err',
                    dat: { ok: false, error: 'MISSING_ROOM_ID' },
                },
            })
        }
        return cpy
    }

    const cells: Record<number, HexCell> = {}
    if (Array.isArray(dat.cells)) {
        for (const raw of dat.cells) {
            const packedCell = packAxial(raw.q, raw.r)
            cells[packedCell] = {
                q: Math.trunc(raw.q),
                r: Math.trunc(raw.r),
                packedCell,
                traversalCost: Math.max(1, Math.trunc(raw.traversalCost ?? 1)),
                capacity: Math.max(1, Math.trunc(raw.capacity ?? 2)),
                passable: raw.passable !== false,
                opaque: Boolean(raw.opaque),
            }
        }
    } else if (typeof dat.radius === 'number') {
        const radius = Math.max(0, Math.trunc(dat.radius))
        const defaultCapacity = Math.max(
            1,
            Math.trunc(dat.defaultCapacity ?? 2),
        )
        for (let q = -radius; q <= radius; q++) {
            const r1 = Math.max(-radius, -q - radius)
            const r2 = Math.min(radius, -q + radius)
            for (let r = r1; r <= r2; r++) {
                const packedCell = packAxial(q, r)
                cells[packedCell] = {
                    q,
                    r,
                    packedCell,
                    traversalCost: 1,
                    capacity: defaultCapacity,
                    passable: true,
                    opaque: false,
                }
            }
        }
    }

    const room: RoomLattice = {
        roomId,
        ambientCdB: Math.trunc(dat.ambientCdB ?? 200),
        stepAcousticLossCdB: Math.max(
            1,
            Math.trunc(dat.stepAcousticLossCdB ?? 60),
        ),
        cells,
        portals: {},
        occupancy: {},
        actors: {},
    }

    cpy.rooms[roomId] = room

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'create-room',
                dat: { ok: true, roomId, cellCount: Object.keys(cells).length },
            },
        })
    }
    return cpy
}

export const upsertPortal = (
    cpy: HexmapModel,
    bal: HexmapBit,
    _ste?: State,
) => {
    const dat = bal?.dat || {}
    const room = dat.roomId ? cpy.rooms[dat.roomId] : undefined
    if (!room) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'upsert-portal-err',
                    dat: { ok: false, error: 'UNKNOWN_ROOM' },
                },
            })
        }
        return cpy
    }

    const cellA =
        typeof dat.cellA === 'number'
            ? dat.cellA
            : packAxial(dat.aQ ?? 0, dat.aR ?? 0)
    const cellB =
        typeof dat.cellB === 'number'
            ? dat.cellB
            : packAxial(dat.bQ ?? 0, dat.bR ?? 0)
    const edgeKey = packEdgeKeyString(cellA, cellB)
    const state: PortalState = dat.state || 'CLOSED'

    const portal: PortalOccluder = {
        portalId: dat.portalId || `portal_${edgeKey}`,
        edgeKey,
        cellA,
        cellB,
        state,
        opticalOpaqueWhenClosed: dat.opticalOpaqueWhenClosed !== false,
        solidWall: Boolean(dat.solidWall),
        openAcousticDampingCdB: Math.max(
            0,
            Math.trunc(dat.openAcousticDampingCdB ?? 0),
        ),
        closedAcousticDampingCdB: Math.max(
            0,
            Math.trunc(dat.closedAcousticDampingCdB ?? 250),
        ),
    }

    room.portals[edgeKey] = portal

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'upsert-portal',
                dat: { ok: true, portal },
            },
        })
    }
    return cpy
}

export const placeActor = (cpy: HexmapModel, bal: HexmapBit, _ste?: State) => {
    const dat = bal?.dat || {}
    const room = dat.roomId ? cpy.rooms[dat.roomId] : undefined
    const actorId: string = dat.actorId || bal?.idx || ''
    if (!room || !actorId) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'place-actor-err',
                    dat: { ok: false, error: 'UNKNOWN_ROOM_OR_ACTOR' },
                },
            })
        }
        return cpy
    }

    const q = Math.trunc(dat.q ?? 0)
    const r = Math.trunc(dat.r ?? 0)
    const packedCell = packAxial(q, r)
    const cell = room.cells[packedCell]
    if (!cell || !cell.passable) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'place-actor-err',
                    dat: { ok: false, error: 'IMPASSABLE_CELL' },
                },
            })
        }
        return cpy
    }

    const existing = room.actors[actorId]
    if (existing) {
        removeOccupancy(room, existing.packedCell, actorId)
    }

    const currentOccupants = (room.occupancy[packedCell] || []).filter(
        (id) => id !== actorId,
    )
    if (currentOccupants.length >= cell.capacity) {
        if (existing) addOccupancy(room, existing.packedCell, actorId)
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'place-actor-err',
                    dat: { ok: false, error: 'CELL_CAPACITY_EXCEEDED' },
                },
            })
        }
        return cpy
    }

    const facing = (((Math.trunc(dat.facing ?? 0) % 6) + 6) % 6) as FacingSector
    const placement: ActorPlacement = {
        actorId,
        roomId: room.roomId,
        q,
        r,
        packedCell,
        facing,
    }

    room.actors[actorId] = placement
    addOccupancy(room, packedCell, actorId)

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'place-actor',
                dat: { ok: true, placement },
            },
        })
    }
    return cpy
}

export const adjudicateMoveIntent = (
    cpy: HexmapModel,
    bal: HexmapBit,
    _ste?: State,
) => {
    const dat = bal?.dat || {}
    const room = dat.roomId ? cpy.rooms[dat.roomId] : undefined
    const actorId: string = dat.actorId || bal?.idx || ''

    if (!room || !actorId || !room.actors[actorId]) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'adjudicate-move-err',
                    dat: { ok: false, reason: 'UNKNOWN_ROOM_OR_ACTOR' },
                },
            })
        }
        return cpy
    }

    const actor = room.actors[actorId]
    const targetQ = Math.trunc(dat.targetQ ?? actor.q)
    const targetR = Math.trunc(dat.targetR ?? actor.r)
    const targetCell = packAxial(targetQ, targetR)
    const seed: string = dat.seed || 'default-seed'
    const limit =
        typeof dat.workEnvelopeLimit === 'number'
            ? dat.workEnvelopeLimit
            : cpy.workEnvelopeLimit

    const pathResult = evaluatePathPure(
        room,
        actor.packedCell,
        targetCell,
        seed,
        limit,
    )
    if (pathResult.ok === false) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'adjudicate-move-err',
                    dat: {
                        ok: false,
                        reason: pathResult.reason,
                        expandedCount: pathResult.expandedCount,
                    },
                },
            })
        }
        return cpy
    }

    const cellObj = room.cells[targetCell]
    const currentOccupants = (room.occupancy[targetCell] || []).filter(
        (id) => id !== actorId,
    )
    let displaced: {
        actorId: string
        fromCell: PackedAxialCell
        toCell: PackedAxialCell
    } | null = null

    // Vacate the mover first so the eviction search sees the mover origin cell
    // as available capacity instead of deadlocking against it.
    removeOccupancy(room, actor.packedCell, actorId)

    if (currentOccupants.length >= cellObj.capacity) {
        const allowDisplacement = dat.allowDisplacement !== false
        if (!allowDisplacement) {
            addOccupancy(room, actor.packedCell, actorId)
            if (bal?.slv != null) {
                bal.slv({
                    hexBit: {
                        idx: 'adjudicate-move-err',
                        dat: { ok: false, reason: 'CELL_CAPACITY_EXCEEDED' },
                    },
                })
            }
            return cpy
        }

        // Deterministic eviction target: first sorted occupant on the overcrowded cell
        const victimId = currentOccupants[0]
        const dispResult = resolveDisplacement(
            room,
            targetCell,
            victimId,
            seed,
            limit,
        )
        if (dispResult.ok === false) {
            addOccupancy(room, actor.packedCell, actorId)
            if (bal?.slv != null) {
                bal.slv({
                    hexBit: {
                        idx: 'adjudicate-move-err',
                        dat: { ok: false, reason: dispResult.reason },
                    },
                })
            }
            return cpy
        }

        const victim = room.actors[victimId]
        const destCoord = unpackAxial(dispResult.destinationCell)
        removeOccupancy(room, victim.packedCell, victimId)
        victim.q = destCoord.q
        victim.r = destCoord.r
        victim.packedCell = dispResult.destinationCell
        addOccupancy(room, victim.packedCell, victimId)

        displaced = {
            actorId: victimId,
            fromCell: targetCell,
            toCell: dispResult.destinationCell,
        }
    }

    actor.q = targetQ
    actor.r = targetR
    actor.packedCell = targetCell
    if (dat.facing !== undefined) {
        actor.facing = (((Math.trunc(dat.facing) % 6) + 6) % 6) as FacingSector
    }
    addOccupancy(room, targetCell, actorId)

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'adjudicate-move',
                dat: {
                    ok: true,
                    placement: { ...actor },
                    path: pathResult.path,
                    costUnits: pathResult.costUnits,
                    displaced,
                },
            },
        })
    }
    return cpy
}

export const readRoom = (cpy: HexmapModel, bal: HexmapBit, _ste?: State) => {
    const roomId = bal?.idx || bal?.dat?.roomId
    const room = roomId ? cpy.rooms[roomId] || null : null

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'read-room',
                dat: { ok: room !== null, room },
            },
        })
    }
    return cpy
}
