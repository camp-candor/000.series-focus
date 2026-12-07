import type { AirlockModel } from '../airlock.model.js'
import type AirlockBit from '../fce/airlock.bit.js'
import type {
    AirlockLintResult,
    AirlockViolationReceipt,
} from '../fce/airlock.interface.js'
import type { CharacterTurnEnvelope } from '../fce/utterance.interface.js'
import type {
    InventorySlot,
    SomaticVector,
} from '../../02.cast.unit/fce/dossier.interface.js'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from '../../02.cast.unit/fce/belief.interface.js'
import type State from '../../99.core/state.js'
import { EpistemicHorizonEnum } from '../../02.cast.unit/fce/belief.interface.js'

const NEGATION_TOKENS: ReadonlySet<string> = new Set([
    'not',
    'no',
    'never',
    'none',
    'cannot',
    'cant',
    'wont',
    'dont',
    'didnt',
    'doesnt',
    'isnt',
    'wasnt',
    'werent',
    'without',
    'hardly',
    'barely',
])

const normalizeToken = (token: string): string => token.trim().toLowerCase()

const normalizeWord = (word: string): string =>
    word.toLowerCase().replace(/[^a-z0-9_]+/g, '')

const tokenizeWords = (text: string): string[] => {
    const src = (text || '').toLowerCase()
    return src
        .split(/[^a-z0-9_']+/)
        .map((w) => normalizeWord(w.replace(/'/g, '')))
        .filter((w) => w.length > 0)
}

const hasActiveVerb = (text: string, verbLower: string): boolean => {
    const words = tokenizeWords(text)
    for (let i = 0; i < words.length; i++) {
        if (words[i] !== verbLower) continue
        let negated = false
        for (let j = Math.max(0, i - 3); j < i; j++) {
            if (NEGATION_TOKENS.has(words[j])) {
                negated = true
                break
            }
        }
        if (!negated) return true
    }
    return false
}

export interface LintSomaticTurnInput {
    turn: CharacterTurnEnvelope
    somatic: SomaticVector
    candidateInventory?: InventorySlot[]
}

export const lintSomaticTurnPure = (
    input: LintSomaticTurnInput,
): AirlockLintResult => {
    const turn = input.turn
    const somatic = input.somatic
    const violations: AirlockViolationReceipt[] = []

    const bannedList = (somatic.bannedKineticVerbs || [])
        .map(normalizeToken)
        .filter(Boolean)
    const bannedSet = new Set(bannedList)

    const motorActions = turn.extractedMotorActions || []
    for (const raw of motorActions) {
        const verb = normalizeToken(raw)
        if (verb && bannedSet.has(verb)) {
            violations.push({
                code: 'SOMATIC_BANNED_VERB',
                actorId: turn.actorId,
                turnId: turn.turnId,
                detail: 'BANNED_MOTOR_ACTION:' + verb,
            })
        }
    }

    const scannedText =
        (turn.interlocutorPercept || '') + '\n' + (turn.spokenText || '')
    const seenVerbs = new Set<string>()
    for (const verb of bannedSet) {
        if (seenVerbs.has(verb)) continue
        seenVerbs.add(verb)
        if (hasActiveVerb(scannedText, verb)) {
            const already = violations.some(
                (v) =>
                    v.code === 'SOMATIC_BANNED_VERB' &&
                    v.detail === 'BANNED_MOTOR_ACTION:' + verb,
            )
            if (!already) {
                violations.push({
                    code: 'SOMATIC_BANNED_VERB',
                    actorId: turn.actorId,
                    turnId: turn.turnId,
                    detail: 'BANNED_VERB_IN_TEXT:' + verb,
                })
            }
        }
    }

    const inventory = input.candidateInventory ?? turn.candidateInventory ?? []
    const availableArms = Math.max(0, Math.floor(somatic.availableArms))
    const occupiedHands = inventory.reduce(
        (sum, slot) => sum + Math.max(0, Math.floor(slot.occupiesHands)),
        0,
    )
    if (occupiedHands > availableArms) {
        violations.push({
            code: 'SOMATIC_HAND_OVERLOAD',
            actorId: turn.actorId,
            turnId: turn.turnId,
            detail:
                'SOMATIC_HAND_CAPACITY_EXCEEDED: occupied=' +
                occupiedHands +
                ' available=' +
                availableArms,
        })
    }

    const hasSpeech =
        (turn.spokenText || '').trim().length > 0 || turn.vocalEnergyCdB > 0
    if (somatic.vocalImpairmentFlag && hasSpeech) {
        violations.push({
            code: 'SOMATIC_VOCAL_IMPAIRED',
            actorId: turn.actorId,
            turnId: turn.turnId,
            detail: 'VOCAL_DELIVERY_IMPAIRED',
        })
    }

    const blocked = violations.length > 0
    return {
        ok: !blocked,
        blocked,
        violations,
        checkedTurnId: turn.turnId,
    }
}

export interface ScanEpistemicLeakInput {
    turn: CharacterTurnEnvelope
    beliefs: Record<string, BeliefRecord>
    mysteries: Record<string, UnresolvedMysteryContract>
}

export const scanEpistemicLeakPure = (
    input: ScanEpistemicLeakInput,
): AirlockLintResult => {
    const turn = input.turn
    const beliefs = input.beliefs || {}
    const mysteries = input.mysteries || {}
    const violations: AirlockViolationReceipt[] = []

    const haystack = (
        (turn.spokenText || '') +
        '\n' +
        (turn.interlocutorPercept || '')
    ).toLowerCase()
    const sortedTopics = Object.keys(beliefs).sort()

    for (const topicId of sortedTopics) {
        const belief = beliefs[topicId]
        if (!belief) continue
        if (
            belief.horizon !== EpistemicHorizonEnum.TOTAL_IGNORANCE &&
            belief.horizon !== EpistemicHorizonEnum.WITHHELD
        ) {
            continue
        }
        const mystery = mysteries[topicId]
        const banned = (mystery?.bannedAttenuationTokens || [])
            .map(normalizeToken)
            .filter(Boolean)
        const uniq = Array.from(new Set(banned)).sort()
        for (const token of uniq) {
            if (token && haystack.includes(token)) {
                violations.push({
                    code: 'EPISTEMIC_FIREWALL_BREACH',
                    actorId: turn.actorId,
                    topicId,
                    turnId: turn.turnId,
                    detail: 'LEAKED_TOKEN:' + token + ' TOPIC:' + topicId,
                })
            }
        }
    }

    const blocked = violations.length > 0
    return {
        ok: !blocked,
        blocked,
        violations,
        checkedTurnId: turn.turnId,
    }
}

export const lintSomaticTurn = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    const dat = (bal?.dat || {}) as Partial<LintSomaticTurnInput>
    if (!dat.turn || !dat.somatic) {
        if (bal?.slv != null) {
            bal.slv({
                airBit: {
                    idx: 'lint-somatic-turn-err',
                    dat: {
                        ok: false,
                        error: 'INVALID_LINT_PAYLOAD: missing turn or somatic',
                    },
                },
            })
        }
        return cpy
    }

    const result = lintSomaticTurnPure({
        turn: dat.turn,
        somatic: dat.somatic,
        candidateInventory: dat.candidateInventory,
    })

    cpy.totalChecks += 1
    if (result.blocked) {
        cpy.totalBlocked += 1
        for (const v of result.violations) cpy.violations.push(v)
    }

    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'lint-somatic-turn',
                dat: {
                    ok: result.ok,
                    blocked: result.blocked,
                    violations: result.violations,
                },
            },
        })
    }
    return cpy
}

export const scanEpistemicLeak = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    const dat = (bal?.dat || {}) as Partial<ScanEpistemicLeakInput>
    if (!dat.turn) {
        if (bal?.slv != null) {
            bal.slv({
                airBit: {
                    idx: 'scan-epistemic-leak-err',
                    dat: {
                        ok: false,
                        error: 'INVALID_LEAK_PAYLOAD: missing turn',
                    },
                },
            })
        }
        return cpy
    }

    const result = scanEpistemicLeakPure({
        turn: dat.turn,
        beliefs: dat.beliefs || {},
        mysteries: dat.mysteries || {},
    })

    cpy.totalChecks += 1
    if (result.blocked) {
        cpy.totalBlocked += 1
        for (const v of result.violations) cpy.violations.push(v)
    }

    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'scan-epistemic-leak',
                dat: {
                    ok: result.ok,
                    blocked: result.blocked,
                    violations: result.violations,
                },
            },
        })
    }
    return cpy
}

export const readViolations = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'read-violations',
                dat: {
                    ok: true,
                    totalChecks: cpy.totalChecks,
                    totalBlocked: cpy.totalBlocked,
                    count: cpy.violations.length,
                    violations: [...cpy.violations],
                },
            },
        })
    }
    return cpy
}

export const clearViolations = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    cpy.violations = []
    cpy.totalChecks = 0
    cpy.totalBlocked = 0

    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'clear-violations',
                dat: { ok: true },
            },
        })
    }
    return cpy
}
