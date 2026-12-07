export enum EpistemicHorizonEnum {
    TOTAL_IGNORANCE = 'TOTAL_IGNORANCE',
    RUMOR_ONLY = 'RUMOR_ONLY',
    FALSE_BELIEF = 'FALSE_BELIEF',
    PARTIAL_FACT = 'PARTIAL_FACT',
    WITHHELD = 'WITHHELD',
    FACTUAL_WITNESS = 'FACTUAL_WITNESS',
}

export type BeliefSourceType =
    'DIRECT_PERCEPT' | 'HEARSAY' | 'DEDUCTION' | 'SHOWRUNNER_OVERRIDE'

export interface BeliefRecord {
    holderId: string
    topicId: string
    proposition: string
    horizon: EpistemicHorizonEnum
    /** Confidence in integer basis points [0..10000]. */
    confidenceBp: number
    /** Canonical event IDs that contributed to this belief (for correlation-aware merging). */
    sourceEventId: string
    contributingEventIds: string[]
    sourceType: BeliefSourceType
    /** Number of hearsay hops from the original direct observation (0 = direct). */
    hopCount: number
}

export interface UnresolvedMysteryContract {
    topicId: string
    summary: string
    /** Tokens that must never leak into speech when horizon is WITHHELD or TOTAL_IGNORANCE. */
    bannedAttenuationTokens: string[]
    /** Tokens permitted as indirect clues; must remain strictly disjoint from bannedAttenuationTokens. */
    permittedClueTokens: string[]
}
