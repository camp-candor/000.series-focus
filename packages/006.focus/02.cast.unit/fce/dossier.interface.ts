export interface SomaticVector {
    /** Number of functional hands/arms available for equipped items (e.g. 0, 1, 2). */
    availableArms: number
    /** Lowercased kinetic verbs strictly forbidden during action linting. */
    bannedKineticVerbs: string[]
    /** Optical acuity in integer basis points [0..10000]. */
    visualAcuityBp: number
    /** Minimum audible signal threshold in integer centi-decibels (cdB). */
    auditoryThresholdCdB: number
    /** True if vocal delivery is physically impaired or restricted. */
    vocalImpairmentFlag: boolean
}

export interface InventorySlot {
    slotId: string
    itemId: string
    /** Number of hands occupied by this item (0 for worn/stowed, 1 or 2 for held). */
    occupiesHands: number
    massGrams?: number
}

export interface VoiceRailProfile {
    /** Neutral register/cadence descriptor (e.g. "clipped_declarative"). */
    registerTag: string
    /** Recurring syntactic or verbal tics. */
    idiolectTics: string[]
    /** Words the actor is stylistically or psychologically barred from using. */
    bannedVocabulary: string[]
    /** Optional short sample lines for voice anchoring. */
    fewShotLines?: string[]
}

export interface EscalationCeiling {
    /** Integer escalation cap [1..5]. */
    maxTier: number
    /** Condition or trigger required before the ceiling can break. */
    breakCondition: string
}

export interface RefusalVector {
    refusalId: string
    /** Categorical boundary the actor refuses to cross under pressure. */
    prohibition: string
    /** Optional provenance identifier (e.g. discovery take ID). */
    provenanceId?: string
}

export interface ActorDossier {
    actorId: string
    displayName: string
    surfaceWant: string
    actualWant: string
    somatic: SomaticVector
    inventory: InventorySlot[]
    voiceRail: VoiceRailProfile
    escalationCeiling: EscalationCeiling
    refusalVectors: RefusalVector[]
    /** Optional metadata tags for downstream filtering. */
    tags?: string[]
}
