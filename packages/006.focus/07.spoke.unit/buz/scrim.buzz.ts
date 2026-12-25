import type { TransformedObserverPercept } from '../../04.airlock.unit/fce/utterance.interface.js'
import {
    SPOKE3_WIRE_VERSION,
    type ActorViewScrimmedTurn,
    type GmRootScrimmedTurn,
    type RoleScrimmedTurnReceipt,
    type ScrimTurnInput,
} from '../fce/spoke.interface.js'
import { sanitizeSceneId } from './ingress.buzz.js'

const freezePercept = (
    p: TransformedObserverPercept,
): TransformedObserverPercept =>
    Object.freeze({
        observerId: p.observerId,
        ...(p.sourceActorId !== undefined
            ? { sourceActorId: p.sourceActorId }
            : {}),
        heardText: p.heardText,
        seenActions: [...(p.seenActions ?? [])],
        microTells: [...(p.microTells ?? [])],
        interlocutorPercept: p.interlocutorPercept,
        acousticHeard: p.acousticHeard,
        opticalSeen: p.opticalSeen,
        acousticClarity: p.acousticClarity,
        visualQualityBp: p.visualQualityBp,
    })

/**
 * Pure role-scrimmed observer receipt formatter.
 * - GM_ROOT receives the complete Dual-Channel record including cameraParenthetical.
 * - ACTOR_VIEW structurally omits cameraParenthetical (never present as a key)
 *   and projects strictly the target observer's TransformedObserverPercept.
 */
export const formatRoleScrimmedTurn = (
    input: ScrimTurnInput,
): RoleScrimmedTurnReceipt => {
    const sceneId = sanitizeSceneId(input.sceneId)
    const turnRec = input.turnRecord
    const turnRecAny = turnRec as any
    const env = input.envelope ?? turnRecAny?.envelope
    const turnId = env?.turnId ?? turnRec?.turnId ?? 'turn_000'
    const actorId =
        env?.actorId ??
        turnRec?.speakerId ??
        turnRecAny?.actorId ??
        'actor_unknown'
    const fencingEpoch = Math.trunc(
        input.fencingEpoch ?? turnRec?.epoch ?? turnRecAny?.fencingEpoch ?? 0,
    )

    const rawPerceptions: Record<string, TransformedObserverPercept> =
        input.perceptionsByActor ?? turnRecAny?.perceptionsByActor ?? {}

    if (input.role === 'GM_ROOT') {
        const frozenMap: Record<string, TransformedObserverPercept> = {}
        const keys = Object.keys(rawPerceptions).sort()
        for (const k of keys) {
            frozenMap[k] = freezePercept(rawPerceptions[k])
        }

        const gmReceipt: GmRootScrimmedTurn = Object.freeze({
            role: 'GM_ROOT',
            persisted: false,
            wireVersion: SPOKE3_WIRE_VERSION,
            sceneId,
            turnId,
            actorId,
            fencingEpoch,
            spokenText: env?.spokenText ?? '',
            cameraParenthetical: env?.cameraParenthetical ?? '',
            interlocutorPercept: env?.interlocutorPercept ?? '',
            extractedMotorActions: Object.freeze([
                ...(env?.extractedMotorActions ?? []),
            ]),
            perceptionsByActor: Object.freeze(frozenMap),
        })
        return gmReceipt
    }

    const observerId =
        typeof input.observerId === 'string' &&
        input.observerId.trim().length > 0
            ? input.observerId.trim()
            : 'observer_unknown'

    const rawPercept = rawPerceptions[observerId] ?? null
    const percept = rawPercept ? freezePercept(rawPercept) : null

    const actorReceipt: ActorViewScrimmedTurn = Object.freeze({
        role: 'ACTOR_VIEW',
        persisted: false,
        wireVersion: SPOKE3_WIRE_VERSION,
        sceneId,
        observerId,
        turnId,
        fencingEpoch,
        visible: percept !== null,
        percept,
    })
    return actorReceipt
}
