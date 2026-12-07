import type { InventorySlot } from '../../02.cast.unit/fce/dossier.interface.js'

export type AcousticClarity = 'CLEAR' | 'MUFFLED' | 'INAUDIBLE'

export interface CharacterTurnEnvelope {
    turnId: string
    actorId: string
    spokenText: string
    extractedMotorActions: string[]
    cameraParenthetical: string
    interlocutorPercept: string
    vocalEnergyCdB: number
    proposedSpatialIntent?: string
    microTells?: string[]
    candidateInventory?: InventorySlot[]
}

export interface TransformedObserverPercept {
    observerId: string
    sourceActorId?: string
    heardText: string
    seenActions: string[]
    microTells: string[]
    interlocutorPercept: string
    acousticHeard: boolean
    opticalSeen: boolean
    acousticClarity: AcousticClarity
    visualQualityBp: number
}
