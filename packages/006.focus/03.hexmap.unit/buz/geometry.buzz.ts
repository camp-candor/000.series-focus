import { createHmac } from 'node:crypto'
import type { HexmapModel } from '../hexmap.model.js'
import type HexmapBit from '../fce/hexmap.bit.js'
import type State from '../../99.core/state.js'
import type {
    AxialCoord,
    FacingSector,
    PackedAxialCell,
    PathResult,
    PortalOccluder,
    RoomLattice,
} from '../fce/hexmap.interface.js'

export const AXIAL_OFFSET = 32768
export const DEFAULT_WORK_ENVELOPE_LIMIT = 512

/** Six pointy-top axial neighbor deltas indexed by FacingSector (0..5). */
export const AXIAL_DIRECTIONS: readonly AxialCoord[] = [
    { q: 1, r: 0 }, // 0: E
    { q: 1, r: -1 }, // 1: NE
    { q: 0, r: -1 }, // 2: NW
    { q: -1, r: 0 }, // 3: W
    { q: -1, r: 1 }, // 4: SW
    { q: 0, r: 1 }, // 5: SE
]

/**
 * Bit-packs signed 16-bit axial coordinates (q, r) into an unsigned 32-bit integer key.
 */
export const packAxial = (q: number, r: number): PackedAxialCell => {
    const pq = (Math.trunc(q) + AXIAL_OFFSET) & 0xffff
    const pr = (Math.trunc(r) + AXIAL_OFFSET) & 0xffff
    return ((pq << 16) | pr) >>> 0
}

export const unpackAxialQ = (packed: PackedAxialCell): number =>
    ((packed >>> 16) & 0xffff) - AXIAL_OFFSET

export const unpackAxialR = (packed: PackedAxialCell): number =>
    (packed & 0xffff) - AXIAL_OFFSET

export const unpackAxial = (packed: PackedAxialCell): AxialCoord => ({
    q: unpackAxialQ(packed),
    r: unpackAxialR(packed),
})

/**
 * Canonical undirected edge key for any pair of packed axial cells.
 */
export const packEdgeKey = (
    cellA: PackedAxialCell,
    cellB: PackedAxialCell,
): bigint => {
    const a = BigInt(cellA >>> 0)
    const b = BigInt(cellB >>> 0)
    return a < b ? (a << BigInt(32)) | b : (b << BigInt(32)) | a
}

export const packEdgeKeyString = (
    cellA: PackedAxialCell,
    cellB: PackedAxialCell,
): string => packEdgeKey(cellA, cellB).toString()

/**
 * Exact axial hexagonal lattice distance metric: max(|dq|, |dr|, |dq + dr|).
 */
export const hexDistance = (a: AxialCoord, b: AxialCoord): number => {
    const dq = a.q - b.q
    const dr = a.r - b.r
    const ds = dq + dr
    return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds))
}

export const hexDistancePacked = (
    a: PackedAxialCell,
    b: PackedAxialCell,
): number => hexDistance(unpackAxial(a), unpackAxial(b))

/**
 * Doubled-coordinate affine centroid (cx, cy) = (4q + 2r, 6r).
 * All centroids, vertices, and edge midpoints are exact integers.
 */
export const toDoubledCentroid = (
    q: number,
    r: number,
): { x: number; y: number } => ({
    x: 4 * q + 2 * r,
    y: 6 * r,
})

/**
 * Integer squared chord distance in affine-Euclidean doubled space:
 * d^2 = 3 * (dx)^2 + (dy)^2, preserving exact Euclidean ordering with zero floats.
 */
export const integerChordDistSq = (a: AxialCoord, b: AxialCoord): number => {
    const ca = toDoubledCentroid(a.q, a.r)
    const cb = toDoubledCentroid(b.q, b.r)
    const dx = ca.x - cb.x
    const dy = ca.y - cb.y
    return 3 * dx * dx + dy * dy
}

/**
 * Six exact integer vertices of hex (q, r) in doubled coordinates (clockwise order).
 */
const hexVerticesDoubled = (
    q: number,
    r: number,
): Array<{ x: number; y: number }> => {
    const { x: cx, y: cy } = toDoubledCentroid(q, r)
    return [
        { x: cx + 2, y: cy - 2 }, // 0: NE-E
        { x: cx + 2, y: cy + 2 }, // 1: E-SE
        { x: cx, y: cy + 4 }, // 2: SE-SW
        { x: cx - 2, y: cy + 2 }, // 3: SW-W
        { x: cx - 2, y: cy - 2 }, // 4: W-NW
        { x: cx, y: cy - 4 }, // 5: NW-NE
    ]
}

/**
 * Exact 2D integer cross-product orientation: (b - a) x (c - a).
 */
const cross2D = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
): number => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

const onSegment = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    px: number,
    py: number,
): boolean =>
    px >= Math.min(ax, bx) &&
    px <= Math.max(ax, bx) &&
    py >= Math.min(ay, by) &&
    py <= Math.max(ay, by)

/**
 * Exact integer finite-segment intersection predicate for segments [A, B] and [C, D].
 */
export const segmentsIntersectInteger = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    dx: number,
    dy: number,
): boolean => {
    const o1 = cross2D(ax, ay, bx, by, cx, cy)
    const o2 = cross2D(ax, ay, bx, by, dx, dy)
    const o3 = cross2D(cx, cy, dx, dy, ax, ay)
    const o4 = cross2D(cx, cy, dx, dy, bx, by)

    if (
        ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
        ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
    ) {
        return true
    }
    if (o1 === 0 && onSegment(ax, ay, bx, by, cx, cy)) return true
    if (o2 === 0 && onSegment(ax, ay, bx, by, dx, dy)) return true
    if (o3 === 0 && onSegment(cx, cy, dx, dy, ax, ay)) return true
    if (o4 === 0 && onSegment(cx, cy, dx, dy, bx, by)) return true
    return false
}

/**
 * Tests whether the finite segment [P0, P1] intersects the boundary or interior of hex (q, r).
 */
const segmentIntersectsHex = (
    p0x: number,
    p0y: number,
    p1x: number,
    p1y: number,
    q: number,
    r: number,
): boolean => {
    const verts = hexVerticesDoubled(q, r)
    for (let i = 0; i < 6; i++) {
        const v0 = verts[i]
        const v1 = verts[(i + 1) % 6]
        if (
            segmentsIntersectInteger(p0x, p0y, p1x, p1y, v0.x, v0.y, v1.x, v1.y)
        ) {
            return true
        }
    }
    return false
}

/**
 * Returns the shared edge segment endpoints (in doubled integer space) between two adjacent hexes,
 * or null if the cells are not immediate neighbors.
 */
const sharedEdgeDoubled = (
    a: AxialCoord,
    b: AxialCoord,
): [{ x: number; y: number }, { x: number; y: number }] | null => {
    const va = hexVerticesDoubled(a.q, a.r)
    const vb = hexVerticesDoubled(b.q, b.r)
    const shared: Array<{ x: number; y: number }> = []
    for (const p of va) {
        if (vb.some((q) => q.x === p.x && q.y === p.y)) {
            shared.push(p)
        }
    }
    if (shared.length !== 2) return null
    return [shared[0], shared[1]]
}

/**
 * Reciprocal exact integer supercover traversal returning every cell in the room whose hex
 * polygon is touched by the finite segment between cellA and cellB (ordered along A -> B).
 */
export const traceSupercoverCells = (
    room: RoomLattice,
    cellA: PackedAxialCell,
    cellB: PackedAxialCell,
): PackedAxialCell[] => {
    if (cellA === cellB) return [cellA]
    const a = unpackAxial(cellA)
    const b = unpackAxial(cellB)

    // Normalize segment endpoints for strict mathematical reciprocity
    const swap = cellA > cellB
    const start = swap ? b : a
    const end = swap ? a : b
    const p0 = toDoubledCentroid(start.q, start.r)
    const p1 = toDoubledCentroid(end.q, end.r)

    const minQ = Math.min(start.q, end.q) - 1
    const maxQ = Math.max(start.q, end.q) + 1
    const minR = Math.min(start.r, end.r) - 1
    const maxR = Math.max(start.r, end.r) + 1

    const touched: Array<{ packed: PackedAxialCell; proj: number }> = []
    const segDx = p1.x - p0.x
    const segDy = p1.y - p0.y

    for (let q = minQ; q <= maxQ; q++) {
        for (let r = minR; r <= maxR; r++) {
            const packed = packAxial(q, r)
            if (packed !== cellA && packed !== cellB && !room.cells[packed])
                continue
            if (
                packed === cellA ||
                packed === cellB ||
                segmentIntersectsHex(p0.x, p0.y, p1.x, p1.y, q, r)
            ) {
                const c = toDoubledCentroid(q, r)
                const proj = (c.x - p0.x) * segDx + (c.y - p0.y) * segDy
                touched.push({ packed, proj })
            }
        }
    }

    touched.sort((x, y) => x.proj - y.proj || x.packed - y.packed)
    const ordered = touched.map((t) => t.packed)
    return swap ? ordered.reverse() : ordered
}

const isPortalOpticalBlocking = (portal: PortalOccluder): boolean => {
    if (portal.solidWall) return true
    if (portal.state === 'OPEN') return false
    return portal.opticalOpaqueWhenClosed
}

/**
 * Exact integer finite-segment optical line-of-sight evaluation.
 * Guarantees strict reciprocity: hasLineOfSight(room, A, B) === hasLineOfSight(room, B, A).
 */
export const hasLineOfSight = (
    room: RoomLattice,
    cellA: PackedAxialCell,
    cellB: PackedAxialCell,
): { clear: boolean; crossedCells: PackedAxialCell[]; blockedBy?: string } => {
    if (cellA === cellB) {
        return { clear: true, crossedCells: [cellA] }
    }

    const low = cellA < cellB ? cellA : cellB
    const high = cellA < cellB ? cellB : cellA
    const cLow = unpackAxial(low)
    const cHigh = unpackAxial(high)
    const p0 = toDoubledCentroid(cLow.q, cLow.r)
    const p1 = toDoubledCentroid(cHigh.q, cHigh.r)

    const crossedCells = traceSupercoverCells(room, cellA, cellB)

    // 1. Intermediate opaque cell check (endpoints are exempt)
    for (const packed of crossedCells) {
        if (packed === cellA || packed === cellB) continue
        const cell = room.cells[packed]
        if (cell && cell.opaque) {
            return { clear: false, crossedCells, blockedBy: `CELL:${packed}` }
        }
    }

    // 2. Opaque portal/wall edge intersection check
    const sortedEdgeKeys = Object.keys(room.portals).sort()
    for (const edgeKey of sortedEdgeKeys) {
        const portal = room.portals[edgeKey]
        if (!isPortalOpticalBlocking(portal)) continue
        const edge = sharedEdgeDoubled(
            unpackAxial(portal.cellA),
            unpackAxial(portal.cellB),
        )
        if (!edge) continue
        if (
            segmentsIntersectInteger(
                p0.x,
                p0.y,
                p1.x,
                p1.y,
                edge[0].x,
                edge[0].y,
                edge[1].x,
                edge[1].y,
            )
        ) {
            return {
                clear: false,
                crossedCells,
                blockedBy: `PORTAL:${portal.portalId}`,
            }
        }
    }

    return { clear: true, crossedCells }
}

/**
 * Three-tier facing-cone resolution using exact integer inner products:
 * - delta <= 1 (Forward 120-deg cone): 10,000 bp
 * - delta == 2 (Oblique rear flank):    2,500 bp
 * - delta == 3 (Directly behind):           0 bp
 */
export const resolveFacingCone = (
    observerHex: PackedAxialCell,
    observerFacing: FacingSector,
    targetHex: PackedAxialCell,
): { relativeSector: 0 | 1 | 2 | 3; facingConeBp: number } => {
    if (observerHex === targetHex) {
        return { relativeSector: 0, facingConeBp: 10000 }
    }

    const obs = unpackAxial(observerHex)
    const tgt = unpackAxial(targetHex)
    const dq = tgt.q - obs.q
    const dr = tgt.r - obs.r
    const vx = 2 * dq + dr
    const vy = 3 * dr

    let bestSector: FacingSector = 0
    let bestScore = Number.NEGATIVE_INFINITY
    let bestDelta = 3

    for (let dir = 0; dir < 6; dir++) {
        const d = AXIAL_DIRECTIONS[dir]
        const ux = 2 * d.q + d.r
        const uy = 3 * d.r
        const score = 3 * vx * ux + vy * uy
        const diff = (dir - observerFacing + 6) % 6
        const delta = Math.min(diff, 6 - diff)

        if (score > bestScore || (score === bestScore && delta < bestDelta)) {
            bestScore = score
            bestSector = dir as FacingSector
            bestDelta = delta
        }
    }

    const rawDiff = (bestSector - observerFacing + 6) % 6
    const relativeSector = Math.min(rawDiff, 6 - rawDiff) as 0 | 1 | 2 | 3

    if (relativeSector <= 1) {
        return { relativeSector, facingConeBp: 10000 }
    }
    if (relativeSector === 2) {
        return { relativeSector, facingConeBp: 2500 }
    }
    return { relativeSector, facingConeBp: 0 }
}

/**
 * Deterministic HMAC-SHA256 tie-break digest for step 3 of the 4-step tie-break cascade.
 */
export const computeSeedTieBreakDigest = (
    seed: string,
    packedCell: PackedAxialCell,
): string =>
    createHmac('sha256', seed).update(String(packedCell), 'utf8').digest('hex')

export const isEdgePassable = (
    room: RoomLattice,
    cellA: PackedAxialCell,
    cellB: PackedAxialCell,
): boolean => {
    const portal = room.portals[packEdgeKeyString(cellA, cellB)]
    if (!portal) return true
    if (portal.solidWall) return false
    return portal.state === 'OPEN'
}

export const getPassableNeighbors = (
    room: RoomLattice,
    packedCell: PackedAxialCell,
): PackedAxialCell[] => {
    const { q, r } = unpackAxial(packedCell)
    const neighbors: PackedAxialCell[] = []
    for (const d of AXIAL_DIRECTIONS) {
        const nextPacked = packAxial(q + d.q, r + d.r)
        const nextCell = room.cells[nextPacked]
        if (!nextCell || !nextCell.passable) continue
        if (!isEdgePassable(room, packedCell, nextPacked)) continue
        neighbors.push(nextPacked)
    }
    return neighbors
}

interface FrontierNode {
    cell: PackedAxialCell
    cost: number
    chordDistSq: number
    tieDigest: string
}

const compareFrontierNodes = (a: FrontierNode, b: FrontierNode): number => {
    if (a.cost !== b.cost) return a.cost - b.cost
    if (a.chordDistSq !== b.chordDistSq) return a.chordDistSq - b.chordDistSq
    if (a.tieDigest !== b.tieDigest) return a.tieDigest < b.tieDigest ? -1 : 1
    return a.cell - b.cell
}

/**
 * Budget-bounded Dijkstra pathfinder enforcing workEnvelopeLimit (default 512) and the
 * 4-step deterministic tie-break cascade:
 *   1. traversal cost ascending
 *   2. integer chord distance squared ascending
 *   3. HMAC-SHA256 seed tie-break digest ascending
 *   4. packed cell ID ascending
 */
export const evaluatePathPure = (
    room: RoomLattice,
    startCell: PackedAxialCell,
    goalCell: PackedAxialCell,
    seed: string = 'default-seed',
    workEnvelopeLimit: number = DEFAULT_WORK_ENVELOPE_LIMIT,
): PathResult => {
    const startObj = room.cells[startCell]
    const goalObj = room.cells[goalCell]
    if (!startObj || !goalObj || !startObj.passable || !goalObj.passable) {
        return { ok: false, reason: 'IMPASSABLE', expandedCount: 0 }
    }
    if (startCell === goalCell) {
        return { ok: true, path: [startCell], costUnits: 0, expandedCount: 0 }
    }

    const goalCoord = unpackAxial(goalCell)
    const bestCost = new Map<PackedAxialCell, number>([[startCell, 0]])
    const cameFrom = new Map<PackedAxialCell, PackedAxialCell>()
    const closed = new Set<PackedAxialCell>()
    const digestCache = new Map<PackedAxialCell, string>()

    const getDigest = (cell: PackedAxialCell): string => {
        let d = digestCache.get(cell)
        if (!d) {
            d = computeSeedTieBreakDigest(seed, cell)
            digestCache.set(cell, d)
        }
        return d
    }

    const open: FrontierNode[] = [
        {
            cell: startCell,
            cost: 0,
            chordDistSq: integerChordDistSq(unpackAxial(startCell), goalCoord),
            tieDigest: getDigest(startCell),
        },
    ]

    let expandedCount = 0

    while (open.length > 0) {
        open.sort(compareFrontierNodes)
        const current = open.shift()!
        if (closed.has(current.cell)) continue

        if (current.cell === goalCell) {
            const path: PackedAxialCell[] = [goalCell]
            let cursor = goalCell
            while (cameFrom.has(cursor)) {
                cursor = cameFrom.get(cursor)!
                path.push(cursor)
            }
            path.reverse()
            return { ok: true, path, costUnits: current.cost, expandedCount }
        }

        expandedCount += 1
        if (expandedCount > workEnvelopeLimit) {
            return { ok: false, reason: 'BUDGET_EXCEEDED', expandedCount }
        }

        closed.add(current.cell)

        const neighbors = getPassableNeighbors(room, current.cell)
        for (const next of neighbors) {
            if (closed.has(next)) continue
            const stepCost = Math.max(1, room.cells[next].traversalCost)
            const tentative = current.cost + stepCost
            const prevBest = bestCost.get(next)
            if (prevBest === undefined || tentative < prevBest) {
                bestCost.set(next, tentative)
                cameFrom.set(next, current.cell)
                open.push({
                    cell: next,
                    cost: tentative,
                    chordDistSq: integerChordDistSq(
                        unpackAxial(next),
                        goalCoord,
                    ),
                    tieDigest: getDigest(next),
                })
            }
        }
    }

    return { ok: false, reason: 'NO_PATH', expandedCount }
}

export const evaluatePath = (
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
                    idx: 'evaluate-path',
                    dat: {
                        ok: false,
                        reason: 'UNKNOWN_ROOM',
                        expandedCount: 0,
                    },
                },
            })
        }
        return cpy
    }

    const startCell =
        typeof dat.startCell === 'number'
            ? dat.startCell
            : packAxial(dat.startQ ?? 0, dat.startR ?? 0)
    const goalCell =
        typeof dat.goalCell === 'number'
            ? dat.goalCell
            : packAxial(dat.goalQ ?? 0, dat.goalR ?? 0)
    const limit =
        typeof dat.workEnvelopeLimit === 'number'
            ? dat.workEnvelopeLimit
            : cpy.workEnvelopeLimit
    const result = evaluatePathPure(
        room,
        startCell,
        goalCell,
        dat.seed || 'default-seed',
        limit,
    )

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'evaluate-path',
                dat: result,
            },
        })
    }
    return cpy
}

export const evaluateLos = (cpy: HexmapModel, bal: HexmapBit, _ste?: State) => {
    const dat = bal?.dat || {}
    const room = dat.roomId ? cpy.rooms[dat.roomId] : undefined
    if (!room) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'evaluate-los-err',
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
    const res = hasLineOfSight(room, cellA, cellB)

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'evaluate-los',
                dat: { ok: true, ...res },
            },
        })
    }
    return cpy
}
