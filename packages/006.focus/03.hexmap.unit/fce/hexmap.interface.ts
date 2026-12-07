/** Unsigned 32-bit bit-packed axial coordinate: (((q + 32768) & 0xFFFF) << 16) | ((r + 32768) & 0xFFFF) >>> 0 */
export type PackedAxialCell = number

/** Pointy-top facing sector integer: 0=E, 1=NE, 2=NW, 3=W, 4=SW, 5=SE */
export type FacingSector = 0 | 1 | 2 | 3 | 4 | 5

export type PortalState = 'OPEN' | 'CLOSED' | 'LOCKED'

export interface AxialCoord {
    q: number
    r: number
}

export interface HexCell {
    q: number
    r: number
    packedCell: PackedAxialCell
    /** Movement traversal cost in integer units (default 1). */
    traversalCost: number
    /** Maximum number of actors permitted simultaneously on this cell. */
    capacity: number
    /** False for solid masonry or pits that block movement. */
    passable: boolean
    /** True if the cell itself blocks line of sight (e.g. pillar, dense smoke). */
    opaque: boolean
}

export interface PortalOccluder {
    portalId: string
    /** Canonical undirected edge key string from packEdgeKey(cellA, cellB).toString(). */
    edgeKey: string
    cellA: PackedAxialCell
    cellB: PackedAxialCell
    state: PortalState
    /** True if this boundary blocks optical line of sight when CLOSED or LOCKED (or always if solid wall). */
    opticalOpaqueWhenClosed: boolean
    /** True if this boundary always blocks movement and sight regardless of state (solid wall). */
    solidWall: boolean
    /** Acoustic attenuation in centi-decibels (cdB) when OPEN. */
    openAcousticDampingCdB: number
    /** Acoustic attenuation in centi-decibels (cdB) when CLOSED, LOCKED, or solidWall. */
    closedAcousticDampingCdB: number
}

export interface ActorPlacement {
    actorId: string
    roomId: string
    q: number
    r: number
    packedCell: PackedAxialCell
    facing: FacingSector
}

export interface RoomLattice {
    roomId: string
    /** Ambient room noise floor in centi-decibels (cdB). */
    ambientCdB: number
    /** Base acoustic drop per hex step in centi-decibels (cdB). */
    stepAcousticLossCdB: number
    /** Cells keyed by packed unsigned 32-bit axial coordinate. */
    cells: Record<number, HexCell>
    /** Portals/walls keyed by canonical undirected edgeKey string. */
    portals: Record<string, PortalOccluder>
    /** Spatial hash bucket: packedCell -> sorted actorId array. */
    occupancy: Record<number, string[]>
    /** Actor placements keyed by actorId. */
    actors: Record<string, ActorPlacement>
}

export type PathResult =
    | {
          ok: true
          path: PackedAxialCell[]
          costUnits: number
          expandedCount: number
      }
    | {
          ok: false
          reason: 'NO_PATH' | 'BUDGET_EXCEEDED' | 'IMPASSABLE' | 'UNKNOWN_ROOM'
          expandedCount: number
      }

export default interface Hexmap {
    idx: string
    rooms: Record<string, RoomLattice>
    workEnvelopeLimit: number
}
