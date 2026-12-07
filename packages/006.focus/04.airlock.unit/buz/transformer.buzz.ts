import type { AirlockModel } from '../airlock.model.js'
import type AirlockBit from '../fce/airlock.bit.js'
import type {
    CharacterTurnEnvelope,
    TransformedObserverPercept,
    AcousticClarity,
} from '../fce/utterance.interface.js'
import type { SomaticVector } from '../../02.cast.unit/fce/dossier.interface.js'
import type { PerceptCandidate } from '../../03.hexmap.unit/fce/percept.interface.js'
import type State from '../../99.core/state.js'

export const DEFAULT_MIN_VISUAL_QUALITY_BP = 2500

export interface TransformObserverInput {
    turn: CharacterTurnEnvelope
    percepts: PerceptCandidate[]
    observerId: string
    observerSomatic: SomaticVector
    minVisualQualityBp?: number
}

const clampBp = (value: number): number => {
    const rounded = Math.round(value)
    if (!Number.isFinite(rounded)) return 0
    if (rounded < 0) return 0
    if (rounded > 10000) return 10000
    return rounded
}

const resolveClarity = (
    heard: boolean,
    signalCdB: number,
    floorCdB: number,
): AcousticClarity => {
    if (!heard) return 'INAUDIBLE'
    const margin = signalCdB - floorCdB
    if (margin >= 200) return 'CLEAR'
    return 'MUFFLED'
}

export const transformForObserverPure = (
    input: TransformObserverInput,
): TransformedObserverPercept => {
    const turn = input.turn
    const percepts = input.percepts || []
    const somatic = input.observerSomatic
    const minVisualQualityBp =
        input.minVisualQualityBp ?? DEFAULT_MIN_VISUAL_QUALITY_BP

    let optical: PerceptCandidate | undefined
    let acoustic: PerceptCandidate | undefined
    for (const p of percepts) {
        if (p.observerId !== input.observerId) continue
        if (p.channel === 'OPTICAL' && !optical) optical = p
        if (p.channel === 'ACOUSTIC' && !acoustic) acoustic = p
    }

    const visualQualityBp =
        optical && optical.facingConeBp > 0
            ? clampBp((somatic.visualAcuityBp * optical.facingConeBp) / 10000)
            : 0

    const opticalSeen =
        optical !== undefined &&
        optical.facingConeBp > 0 &&
        somatic.visualAcuityBp > 0 &&
        visualQualityBp >= 1

    const acousticSignal = acoustic ? acoustic.signalCdB : 0
    const acousticFloor = Math.max(
        acoustic ? acoustic.ambientCdB : 0,
        somatic.auditoryThresholdCdB,
    )
    const acousticHeard =
        acoustic !== undefined && acousticSignal > somatic.auditoryThresholdCdB

    const clarity = resolveClarity(acousticHeard, acousticSignal, acousticFloor)

    const heardText = acousticHeard ? turn.spokenText : ''
    const seenActions = opticalSeen
        ? [...(turn.extractedMotorActions || [])]
        : []

    const rawTells = turn.microTells || []
    const microTells =
        visualQualityBp >= minVisualQualityBp ? [...rawTells] : []

    const interlocutorPercept =
        opticalSeen || acousticHeard ? turn.interlocutorPercept : ''

    return {
        observerId: input.observerId,
        ...(turn.actorId ? { sourceActorId: turn.actorId } : {}),
        heardText,
        seenActions,
        microTells,
        interlocutorPercept,
        acousticHeard,
        opticalSeen,
        acousticClarity: clarity,
        visualQualityBp,
    }
}

export const transformForObserver = (
    cpy: AirlockModel,
    bal: AirlockBit,
    _ste?: State,
) => {
    const dat = (bal?.dat || {}) as Partial<TransformObserverInput>
    if (!dat.turn || !dat.observerId || !dat.observerSomatic) {
        if (bal?.slv != null) {
            bal.slv({
                airBit: {
                    idx: 'transform-for-observer-err',
                    dat: { ok: false, error: 'INVALID_TRANSFORM_PAYLOAD' },
                },
            })
        }
        return cpy
    }

    const percept = transformForObserverPure({
        turn: dat.turn,
        percepts: dat.percepts || [],
        observerId: dat.observerId,
        observerSomatic: dat.observerSomatic,
        minVisualQualityBp: dat.minVisualQualityBp,
    })

    if (bal?.slv != null) {
        bal.slv({
            airBit: {
                idx: 'transform-for-observer',
                dat: { ok: true, percept },
            },
        })
    }
    return cpy
}
