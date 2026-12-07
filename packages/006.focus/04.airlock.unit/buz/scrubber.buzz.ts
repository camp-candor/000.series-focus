import type { AirlockModel } from '../airlock.model.js'
import type AirlockBit from '../fce/airlock.bit.js'
import type {
    CompileActorContextInput,
    CompiledActorContext,
} from '../fce/airlock.interface.js'
import type State from '../../99.core/state.js'
import { EpistemicHorizonEnum } from '../../02.cast.unit/fce/belief.interface.js'

export const VOICE_RAIL_OPEN_TAG = '<character_voice_rail'
export const VOICE_RAIL_CLOSE_TAG = '</character_voice_rail>'

export const escapeXmlData = (raw: string): string => {
    const src = raw ?? ''
    let out = ''
    for (let i = 0; i < src.length; i++) {
        const ch = src[i]
        if (ch === '&') out += '&amp;'
        else if (ch === '<') out += '&lt;'
        else if (ch === '>') out += '&gt;'
        else if (ch === '"') out += '&quot;'
        else if (ch === "'") out += '&apos;'
        else out += ch
    }
    return out
}

const normalizeToken = (token: string): string => token.trim().toLowerCase()

const buildVoiceRailXml = (actorId: string, voiceNotes: string): string => {
    const safeActor = escapeXmlData(actorId)
    const safeNotes = escapeXmlData(voiceNotes ?? '')
    return (
        VOICE_RAIL_OPEN_TAG +
        ' actor="' +
        safeActor +
        '" verbatim="true" executable="false">' +
        safeNotes +
        VOICE_RAIL_CLOSE_TAG
    )
}

export const compileActorContextPure = (
    input: CompileActorContextInput,
): CompiledActorContext => {
    const actor = input.actor
    const beliefs = input.beliefs || {}
    const mysteries = input.mysteries || {}
    const voiceNotes = input.voiceNotes ?? ''

    const sortedTopics = Object.keys(beliefs).sort()
    const includedTopics: string[] = []
    const omittedTopics: string[] = []
    const permittedClueTokens: string[] = []
    const withheldBannedTokens: string[] = []
    const lines: string[] = []

    lines.push('ACTOR:' + actor.actorId + ' DISPLAY:' + actor.displayName)
    lines.push('WANT:' + (actor.surfaceWant || ''))
    lines.push('REGISTER:' + (actor.voiceRail?.registerTag || 'neutral'))

    for (const topicId of sortedTopics) {
        const belief = beliefs[topicId]
        if (!belief) continue
        if (belief.horizon === EpistemicHorizonEnum.TOTAL_IGNORANCE) {
            omittedTopics.push(topicId)
            continue
        }
        includedTopics.push(topicId)
        const mystery = mysteries[topicId]
        if (belief.horizon === EpistemicHorizonEnum.PARTIAL_FACT) {
            const clues = (mystery?.permittedClueTokens || [])
                .map(normalizeToken)
                .filter(Boolean)
            const uniq = Array.from(new Set(clues)).sort()
            for (const c of uniq) {
                if (!permittedClueTokens.includes(c))
                    permittedClueTokens.push(c)
            }
            const clueSuffix =
                uniq.length > 0 ? ' | clues: ' + uniq.join(',') : ''
            lines.push(
                '[PARTIAL_FACT:' +
                    topicId +
                    '] ' +
                    (belief.proposition || '') +
                    clueSuffix,
            )
        } else if (belief.horizon === EpistemicHorizonEnum.WITHHELD) {
            const banned = (mystery?.bannedAttenuationTokens || [])
                .map(normalizeToken)
                .filter(Boolean)
            const uniq = Array.from(new Set(banned)).sort()
            for (const b of uniq) {
                if (!withheldBannedTokens.includes(b))
                    withheldBannedTokens.push(b)
            }
            lines.push('[WITHHELD:' + topicId + '] access restricted')
        } else if (belief.horizon === EpistemicHorizonEnum.RUMOR_ONLY) {
            lines.push(
                '[RUMOR_ONLY:' + topicId + '] ' + (belief.proposition || ''),
            )
        } else if (belief.horizon === EpistemicHorizonEnum.FALSE_BELIEF) {
            lines.push(
                '[FALSE_BELIEF:' + topicId + '] ' + (belief.proposition || ''),
            )
        } else {
            lines.push(
                '[FACTUAL_WITNESS:' +
                    topicId +
                    '] ' +
                    (belief.proposition || ''),
            )
        }
    }

    permittedClueTokens.sort()
    withheldBannedTokens.sort()

    const voiceRailXml = buildVoiceRailXml(actor.actorId, voiceNotes)
    lines.push(voiceRailXml)

    return {
        actorId: actor.actorId,
        promptText: lines.join('\n'),
        includedTopics,
        omittedTopics,
        permittedClueTokens,
        withheldBannedTokens,
        voiceRailXml,
    }
}

export const initAirlock = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    cpy.idx = bal?.idx || 'air00'
    cpy.totalChecks = 0
    cpy.totalBlocked = 0
    cpy.violations = []

    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'init-airlock',
                dat: { ok: true, idx: cpy.idx },
            },
        })
    }
    return cpy
}

export const compileActorContext = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    const dat = (bal?.dat || {}) as Partial<CompileActorContextInput>
    if (!dat.actor || !dat.actor.actorId) {
        if (bal?.slv != null) {
            bal.slv({
                airBit: {
                    idx: 'compile-actor-context-err',
                    dat: {
                        ok: false,
                        error: 'INVALID_COMPILE_PAYLOAD: missing actor',
                    },
                },
            })
        }
        return cpy
    }

    const context = compileActorContextPure({
        actor: dat.actor,
        beliefs: dat.beliefs || {},
        mysteries: dat.mysteries || {},
        voiceNotes: dat.voiceNotes || '',
    })

    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'compile-actor-context',
                dat: { ok: true, context },
            },
        })
    }
    return cpy
}
