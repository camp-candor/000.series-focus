import type { FacingSector, PackedAxialCell } from './hexmap.interface.js'

export type PerceptChannel = 'OPTICAL' | 'ACOUSTIC'

/**
 * Scrubbed, objective sensory receipt emitted by 03.hexmap.unit.
 * Contains strictly geometric and physical quantities with zero narrative prose.
 */
export interface PerceptCandidate {
    roomId: string
    observerId: string
    sourceActorId?: string
    channel: PerceptChannel
    sourceHex: PackedAxialCell
    targetHex: PackedAxialCell
    hexDistance: number
    /** Received acoustic signal in centi-decibels (cdB); 0 for pure optical percepts. */
    signalCdB: number
    /** Room ambient floor in centi-decibels (cdB). */
    ambientCdB: number
    /** Angular delta [0..3] between observer facing and bearing to source. */
    relativeSector: 0 | 1 | 2 | 3
    /** Optical facing-cone multiplier in basis points (10000, 2500, or 0). */
    facingConeBp: number
    /** Observer facing sector at the instant of evaluation. */
    observerFacing: FacingSector
}
