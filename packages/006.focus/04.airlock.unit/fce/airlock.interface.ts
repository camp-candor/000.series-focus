import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from '../../02.cast.unit/fce/belief.interface.js'
import type { ActorDossier } from '../../02.cast.unit/fce/dossier.interface.js'

export type AirlockViolationCode =
    | 'SOMATIC_BANNED_VERB'
    | 'SOMATIC_HAND_OVERLOAD'
    | 'SOMATIC_VOCAL_IMPAIRED'
    | 'EPISTEMIC_FIREWALL_BREACH'

export interface AirlockViolationReceipt {
    code: AirlockViolationCode
    actorId: string
    topicId?: string
    turnId?: string
    detail: string
}

export interface CompiledActorContext {
    actorId: string
    promptText: string
    includedTopics: string[]
    omittedTopics: string[]
    permittedClueTokens: string[]
    withheldBannedTokens: string[]
    voiceRailXml: string
}

export interface CompileActorContextInput {
    actor: ActorDossier
    beliefs: Record<string, BeliefRecord>
    mysteries: Record<string, UnresolvedMysteryContract>
    voiceNotes?: string
}

export interface AirlockLintResult {
    ok: boolean
    blocked: boolean
    violations: AirlockViolationReceipt[]
    checkedTurnId?: string
    detail?: string
}

export default interface Airlock {
    idx: string
    totalChecks: number
    totalBlocked: number
    violations: AirlockViolationReceipt[]
}
