import type { ConductorModel } from '../conductor.model.js'
import type ConductorBit from '../fce/conductor.bit.js'
import type State from '../../99.core/state.js'
import * as ActCst from '../../02.cast.unit/cast.action.js'
import * as ActHex from '../../03.hexmap.unit/hexmap.action.js'
import * as ActAir from '../../04.airlock.unit/airlock.action.js'
import * as ActVbx from '../../05.voicebox.unit/voicebox.action.js'
import type { ActorDossier } from '../../02.cast.unit/fce/dossier.interface.js'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from '../../02.cast.unit/fce/belief.interface.js'
import type { PerceptCandidate } from '../../03.hexmap.unit/fce/percept.interface.js'
import type {
    AirlockViolationReceipt,
    CompiledActorContext,
} from '../../04.airlock.unit/fce/airlock.interface.js'
import type { TransformedObserverPercept } from '../../04.airlock.unit/fce/utterance.interface.js'
import type {
    VoiceboxDrainageReceipt,
    VoiceboxSessionId,
} from '../../05.voicebox.unit/fce/voicebox.interface.js'
import { deriveVoiceboxSessionId } from '../../05.voicebox.unit/buz/voicebox.buzz.js'
import type {
    ConductorTurn,
    EpistemicTranscriptEntry,
    SceneState,
    StartScenePayload,
    StepSceneTurnPayload,
    TurnRecord,
} from '../fce/conductor.interface.js'
import {
    DEFAULT_MAX_RETRIES_PER_TURN,
    DEFAULT_MAX_TURNS_PER_SCENE,
    clampMaxRetriesPerTurn,
    createDivergenceCounter,
    recordDivergenceFailure,
    verifyFencingEpoch,
    verifySceneTurnCeiling,
} from './circuit.buzz.js'
import { verifyCallStackPure } from './mutex.buzz.js'

export const initConductor = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    cpy.idx = bal?.idx || 'cnd00'
    cpy.scenes = {}
    cpy.defaultMaxTurnsPerScene =
        typeof bal?.dat?.maxTurnsPerScene === 'number' &&
        bal.dat.maxTurnsPerScene > 0
            ? Math.trunc(bal.dat.maxTurnsPerScene)
            : DEFAULT_MAX_TURNS_PER_SCENE
    cpy.defaultMaxRetriesPerTurn = clampMaxRetriesPerTurn(
        bal?.dat?.maxRetriesPerTurn,
    )

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'init-conductor',
                dat: {
                    ok: true,
                    idx: cpy.idx,
                    defaultMaxTurnsPerScene: cpy.defaultMaxTurnsPerScene,
                    defaultMaxRetriesPerTurn: cpy.defaultMaxRetriesPerTurn,
                },
            },
        })
    }
    return cpy
}

const getCastSlice = (
    ste?: State,
): {
    actors: Record<string, ActorDossier>
    beliefs: Record<string, Record<string, BeliefRecord>>
    mysteries: Record<string, UnresolvedMysteryContract>
} => {
    const cast = ste?.value?.cast
    return {
        actors: cast?.actors || {},
        beliefs: cast?.beliefs || {},
        mysteries: cast?.mysteries || {},
    }
}

/**
 * Scene Genesis Provisioning Cascade:
 * 1. Seals H_root via 02.cast.unit.
 * 2. Stages every participant onto its starting hex in 03.hexmap.unit.
 * 3. Compiles scrubbed contexts via 04.airlock.unit and spawns isolated voiceboxes via 05.voicebox.unit.
 */
export const startSceneConductor = async (
    cpy: ConductorModel,
    bal: ConductorBit,
    ste?: State,
): Promise<ConductorModel> => {
    const payload = bal?.dat as StartScenePayload | undefined
    if (
        !ste ||
        !payload ||
        !payload.sceneId ||
        !payload.roomId ||
        !Array.isArray(payload.participants) ||
        payload.participants.length === 0
    ) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'start-scene-err',
                    dat: { ok: false, error: 'INVALID_START_SCENE_PAYLOAD' },
                },
            })
        }
        return cpy
    }

    const existing = cpy.scenes[payload.sceneId]
    if (existing && existing.lifecycle === 'CLOSED') {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'start-scene-err',
                    dat: {
                        ok: false,
                        error: `SCENE_TOMBSTONED:${payload.sceneId}`,
                    },
                },
            })
        }
        return cpy
    }

    // 1. Seal canonical cast snapshot H_root
    const sealRes = await ste.hunt(ActCst.SEAL_CAST_SNAPSHOT, {})
    if (!sealRes?.cstBit?.dat?.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'start-scene-err',
                    dat: {
                        ok: false,
                        error:
                            sealRes?.cstBit?.dat?.error || 'CAST_SEAL_FAILED',
                    },
                },
            })
        }
        return cpy
    }
    const snapshotHash: string = sealRes.cstBit.dat.stateSnapshotHash
    const { actors, beliefs, mysteries } = getCastSlice(ste)

    // Verify room exists in 03.hexmap.unit
    const roomCheck = await ste.hunt(ActHex.READ_ROOM, { idx: payload.roomId })
    if (!roomCheck?.hexBit?.dat?.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'start-scene-err',
                    dat: { ok: false, error: `UNKNOWN_ROOM:${payload.roomId}` },
                },
            })
        }
        return cpy
    }

    const nowMs = payload.nowMs ?? Date.now()
    const participantIds: string[] = []
    const voiceboxSessionIds: Record<string, VoiceboxSessionId> = {}
    const actorTranscripts: Record<string, TransformedObserverPercept[]> = {}

    // 2. Stage participants on hexmap and spawn isolated voicebox sessions
    for (const p of payload.participants) {
        const dossier = actors[p.actorId]
        if (!dossier) {
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'start-scene-err',
                        dat: {
                            ok: false,
                            error: `UNREGISTERED_ACTOR:${p.actorId}`,
                        },
                    },
                })
            }
            return cpy
        }

        const placeRes = await ste.hunt(ActHex.PLACE_ACTOR, {
            dat: {
                roomId: payload.roomId,
                actorId: p.actorId,
                q: p.q,
                r: p.r,
                facing: p.facing,
            },
        })
        if (!placeRes?.hexBit?.dat?.ok) {
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'start-scene-err',
                        dat: {
                            ok: false,
                            error: `PLACE_ACTOR_FAILED:${p.actorId}:${placeRes?.hexBit?.dat?.error || 'UNKNOWN'}`,
                        },
                    },
                })
            }
            return cpy
        }

        const ctxRes = await ste.hunt(ActAir.COMPILE_ACTOR_CONTEXT, {
            dat: {
                actor: dossier,
                beliefs: beliefs[p.actorId] || {},
                mysteries,
                voiceNotes: '',
            },
        })
        if (!ctxRes?.airBit?.dat?.ok) {
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'start-scene-err',
                        dat: {
                            ok: false,
                            error: `CONTEXT_COMPILE_FAILED:${p.actorId}`,
                        },
                    },
                })
            }
            return cpy
        }
        const compiledContext: CompiledActorContext = ctxRes.airBit.dat.context

        const spawnRes = await ste.hunt(ActVbx.SPAWN_VOICEBOX_SESSION, {
            dat: {
                storySessionId: payload.sceneId,
                actorId: p.actorId,
                persona: {
                    actorId: p.actorId,
                    compiledContext,
                    snapshotHash,
                    compiledAt: nowMs,
                },
                tokenLeash: payload.tokenLeash,
                nowMs,
            },
        })
        if (!spawnRes?.vbxBit?.dat?.ok) {
            if (bal?.slv != null) {
                bal.slv({
                    cndBit: {
                        idx: 'start-scene-err',
                        dat: {
                            ok: false,
                            error: `VOICEBOX_SPAWN_FAILED:${p.actorId}:${spawnRes?.vbxBit?.dat?.error || 'UNKNOWN'}`,
                        },
                    },
                })
            }
            return cpy
        }

        participantIds.push(p.actorId)
        voiceboxSessionIds[p.actorId] = deriveVoiceboxSessionId(
            payload.sceneId,
            p.actorId,
        )
        actorTranscripts[p.actorId] = []
    }

    const scene: SceneState = {
        sceneId: payload.sceneId,
        roomId: payload.roomId,
        lifecycle: 'ACTIVE',
        snapshotHash,
        fencingEpoch: 1,
        participantIds,
        voiceboxSessionIds,
        turnCursor: 0,
        turnCount: 0,
        maxTurnsPerScene: Math.max(
            1,
            Math.trunc(payload.maxTurnsPerScene ?? cpy.defaultMaxTurnsPerScene),
        ),
        maxRetriesPerTurn: clampMaxRetriesPerTurn(
            payload.maxRetriesPerTurn ?? cpy.defaultMaxRetriesPerTurn,
        ),
        transcript: [],
        actorTranscripts,
        turnHistory: [],
        divergenceLog: [],
        activeLocks: {},
        transactions: {},
        drainageReceipts: {},
        createdAt: nowMs,
        closedAt: null,
    }

    cpy.scenes[scene.sceneId] = scene

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'start-scene',
                dat: { ok: true, scene },
            },
        })
    }
    return cpy
}

/**
 * Mediated Turn Execution Loop:
 *   select speaker -> check call-stack and fencing epoch -> compile scrubbed context (04.airlock)
 *   -> invoke speaker voicebox (05.voicebox) -> lint somatic + epistemic invariants (04.airlock)
 *   -> retry up to maxRetriesPerTurn (<= 3, Three-Cycle Divergence Breaker)
 *   -> adjudicate spatial move intent (03.hexmap) -> run witness sweep (03.hexmap)
 *   -> transform observations per listener (04.airlock) -> append filtered percepts
 */
export const stepSceneTurn = async (
    cpy: ConductorModel,
    bal: ConductorBit,
    ste?: State,
): Promise<ConductorModel> => {
    const payload = bal?.dat as StepSceneTurnPayload | undefined
    const scene = payload?.sceneId ? cpy.scenes[payload.sceneId] : undefined

    if (!ste || !payload || !scene) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: { ok: false, errorCode: 'SCENE_NOT_FOUND' },
                },
            })
        }
        return cpy
    }

    if (scene.lifecycle !== 'ACTIVE') {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: {
                        ok: false,
                        errorCode: 'SCENE_NOT_ACTIVE',
                        detail: `lifecycle=${scene.lifecycle}`,
                    },
                },
            })
        }
        return cpy
    }

    const ceilingCheck = verifySceneTurnCeiling(scene)
    if ('code' in ceilingCheck) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: {
                        ok: false,
                        errorCode: ceilingCheck.code,
                        detail: ceilingCheck.detail,
                    },
                },
            })
        }
        return cpy
    }

    const epochCheck = verifyFencingEpoch(
        scene.fencingEpoch,
        payload.expectedEpoch,
    )
    if ('code' in epochCheck) {
        const conflictRecord: TurnRecord = {
            turnId: `turn_${scene.turnCount + 1}_conflict`,
            epoch: scene.fencingEpoch,
            speakerId:
                payload.speakerId || scene.participantIds[scene.turnCursor],
            status: 'EPOCH_CONFLICT',
            attempts: 0,
            violations: [],
            errorCode: epochCheck.code,
            detail: epochCheck.detail,
        }
        scene.turnHistory.push(conflictRecord)
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: { ok: false, ...epochCheck, record: conflictRecord },
                },
            })
        }
        return cpy
    }

    const speakerId =
        payload.speakerId && scene.participantIds.includes(payload.speakerId)
            ? payload.speakerId
            : scene.participantIds[
                  scene.turnCursor % scene.participantIds.length
              ]

    const stackCheck = verifyCallStackPure(payload.callStack || [], speakerId)
    if ('code' in stackCheck) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: {
                        ok: false,
                        errorCode: stackCheck.code,
                        detail: stackCheck.detail,
                    },
                },
            })
        }
        return cpy
    }

    const { actors, beliefs, mysteries } = getCastSlice(ste)
    const speakerDossier = actors[speakerId]
    const speakerSessionId = scene.voiceboxSessionIds[speakerId]
    const turnId = `${scene.sceneId}_t${scene.turnCount + 1}`
    const nowMs = payload.nowMs ?? Date.now()

    if (!speakerDossier || !speakerSessionId) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: {
                        ok: false,
                        errorCode: 'UNKNOWN_SPEAKER',
                        detail: speakerId,
                    },
                },
            })
        }
        return cpy
    }

    // 1. Compile scrubbed speaker context via 04.airlock.unit
    const ctxRes = await ste.hunt(ActAir.COMPILE_ACTOR_CONTEXT, {
        dat: {
            actor: speakerDossier,
            beliefs: beliefs[speakerId] || {},
            mysteries,
            voiceNotes: '',
        },
    })
    if (!ctxRes?.airBit?.dat?.ok) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-err',
                    dat: { ok: false, errorCode: 'CONTEXT_COMPILE_FAILED' },
                },
            })
        }
        return cpy
    }
    const compiledContext: CompiledActorContext = ctxRes.airBit.dat.context

    // Build speaker stimulus from their own private observable transcript if none supplied
    const speakerHistory = scene.actorTranscripts[speakerId] || []
    const lastPercept = speakerHistory[speakerHistory.length - 1] as
        (TransformedObserverPercept & { heardText?: string }) | undefined
    const baseStimulus =
        payload.stimulus ??
        (lastPercept
            ? `[OBSERVED from ${lastPercept.sourceActorId || 'unknown'}] speech=${lastPercept.heardText || 'none'} | action=${lastPercept.interlocutorPercept || 'none'}`
            : '[SCENE_OPEN] Take your turn.')

    // 2. Bounded retry loop guarded by Three-Cycle Divergence Circuit Breaker
    let counter = createDivergenceCounter(
        turnId,
        speakerId,
        scene.maxRetriesPerTurn,
    )
    let acceptedTurn: ConductorTurn | null = null
    let lastViolations: AirlockViolationReceipt[] = []
    let attempts = 0

    while (attempts < counter.maxRetriesPerTurn) {
        attempts += 1
        const attemptStimulus =
            attempts === 1
                ? baseStimulus
                : `${baseStimulus} | [RETRY ${attempts}/${counter.maxRetriesPerTurn}] Fix violations: ${lastViolations.map((v) => v.code).join(',')}`

        const fixtureTurn = payload.turnGenerator
            ? payload.turnGenerator({
                  scene,
                  speakerId,
                  compiledContext,
                  stimulus: attemptStimulus,
                  attempt: attempts,
                  turnId,
              })
            : undefined

        const invokeRes = await ste.hunt(ActVbx.INVOKE_VOICEBOX_TURN, {
            dat: {
                sessionId: speakerSessionId,
                turnId,
                stimulus: attemptStimulus,
                expectedSnapshotHash: scene.snapshotHash,
                mode: payload.mode || 'FIXTURE',
                ...(fixtureTurn ? { fixtureTurn } : {}),
                ...(payload.endpointUrl
                    ? { endpointUrl: payload.endpointUrl }
                    : {}),
                ...(payload.fetchImpl ? { fetchImpl: payload.fetchImpl } : {}),
                nowMs,
            },
        })

        if (!invokeRes?.vbxBit?.dat?.ok || !invokeRes.vbxBit.dat.turn) {
            const runnerViolation: AirlockViolationReceipt = {
                code: 'SOMATIC_BANNED_VERB',
                actorId: speakerId,
                turnId,
                detail: `VOICEBOX_ERROR:${invokeRes?.vbxBit?.dat?.errorCode || 'RUNNER_FAILED'}`,
            }
            lastViolations = [runnerViolation]
            counter = recordDivergenceFailure(counter, lastViolations)
            if (counter.tripped) break
            continue
        }

        const candidateTurn: ConductorTurn = invokeRes.vbxBit.dat.turn

        // Lint somatic invariants (T0 = $0.00)
        const somaticRes = await ste.hunt(ActAir.LINT_SOMATIC_TURN, {
            dat: { turn: candidateTurn, somatic: speakerDossier.somatic },
        })
        // Scan post-generation epistemic leaks (T0 = $0.00)
        const leakRes = await ste.hunt(ActAir.SCAN_EPISTEMIC_LEAK, {
            dat: {
                turn: candidateTurn,
                beliefs: beliefs[speakerId] || {},
                mysteries,
            },
        })

        const combinedViolations: AirlockViolationReceipt[] = [
            ...(somaticRes?.airBit?.dat?.violations || []),
            ...(leakRes?.airBit?.dat?.violations || []),
        ]

        if (combinedViolations.length === 0) {
            acceptedTurn = candidateTurn
            break
        }

        lastViolations = combinedViolations
        counter = recordDivergenceFailure(counter, combinedViolations)
        if (counter.tripped) break
    }

    // Circuit breaker tripped -> halt turn cleanly without polluting peer sessions
    if (!acceptedTurn) {
        scene.divergenceLog.push(counter)
        const haltedRecord: TurnRecord = {
            turnId,
            epoch: scene.fencingEpoch,
            speakerId,
            status: 'CIRCUIT_BREAKER_HALTED',
            attempts,
            violations: lastViolations,
            errorCode: 'THREE_CYCLE_DIVERGENCE_TRIPPED',
            detail: `Turn ${turnId} halted after ${attempts} failed attempts for ${speakerId}`,
        }
        scene.turnHistory.push(haltedRecord)

        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'step-scene-turn-halted',
                    dat: {
                        ok: false,
                        halted: true,
                        errorCode: 'THREE_CYCLE_DIVERGENCE_TRIPPED',
                        divergence: counter,
                        record: haltedRecord,
                    },
                },
            })
        }
        return cpy
    }

    const settledTurn: ConductorTurn = acceptedTurn

    // 3. Adjudicate optional spatial move intent synchronously via 03.hexmap.unit
    let spatialReceipt: EpistemicTranscriptEntry['spatialReceipt'] = undefined
    const moveIntent = settledTurn.proposedSpatialIntent as
        | {
              kind?: unknown
              targetQ?: unknown
              targetR?: unknown
              facing?: unknown
          }
        | undefined
    if (
        moveIntent &&
        typeof moveIntent === 'object' &&
        moveIntent.kind === 'MOVE' &&
        typeof moveIntent.targetQ === 'number' &&
        typeof moveIntent.targetR === 'number'
    ) {
        const roomBefore = (
            await ste.hunt(ActHex.READ_ROOM, { idx: scene.roomId })
        )?.hexBit?.dat?.room
        const fromCell = roomBefore?.actors?.[speakerId]?.packedCell ?? 0
        const moveRes = await ste.hunt(ActHex.ADJUDICATE_MOVE_INTENT, {
            dat: {
                roomId: scene.roomId,
                actorId: speakerId,
                targetQ: moveIntent.targetQ,
                targetR: moveIntent.targetR,
                facing: moveIntent.facing,
                seed: payload.seed || turnId,
            },
        })
        if (moveRes?.hexBit?.dat?.ok) {
            spatialReceipt = {
                ok: true,
                fromCell,
                toCell: moveRes.hexBit.dat.placement.packedCell,
            }
        } else {
            spatialReceipt = {
                ok: false,
                fromCell,
                toCell: fromCell,
                reason: moveRes?.hexBit?.dat?.reason || 'MOVE_REJECTED',
            }
        }
    }

    // 4. Run objective spatial/acoustic witness sweep via 03.hexmap.unit
    const sweepRes = await ste.hunt(ActHex.EVALUATE_WITNESS_SWEEP, {
        dat: {
            roomId: scene.roomId,
            sourceActorId: speakerId,
            vocalEnergyCdB: settledTurn.vocalEnergyCdB ?? 0,
        },
    })
    const rawPercepts: PerceptCandidate[] =
        sweepRes?.hexBit?.dat?.percepts || []

    // 5. Transform perceptions per listening peer via 04.airlock.unit
    const perceptionsByActor: Record<string, TransformedObserverPercept> = {}
    const visibleToActorIds: string[] = [speakerId]

    for (const observerId of scene.participantIds) {
        if (observerId === speakerId) continue
        const observerDossier = actors[observerId]
        if (!observerDossier) continue

        const txRes = await ste.hunt(ActAir.TRANSFORM_FOR_OBSERVER, {
            dat: {
                turn: settledTurn,
                percepts: rawPercepts,
                observerId,
                observerSomatic: observerDossier.somatic,
            },
        })
        if (!txRes?.airBit?.dat?.ok) continue
        const rawTransformed = txRes.airBit.dat
            .percept as TransformedObserverPercept
        // Attach deterministic observer aliases (see/hear/speech) for downstream
        // transcript consumers. Aliases stay empty when the channel was not
        // perceived so epistemic isolation is never weakened by convenience fields.
        const transformed = {
            ...rawTransformed,
            canSee: rawTransformed.opticalSeen,
            canHear: rawTransformed.acousticHeard,
            spokenText: rawTransformed.acousticHeard
                ? rawTransformed.heardText
                : '',
            observableAction:
                rawTransformed.opticalSeen || rawTransformed.acousticHeard
                    ? rawTransformed.interlocutorPercept
                    : '',
        } as TransformedObserverPercept
        perceptionsByActor[observerId] = transformed

        if (transformed.opticalSeen || transformed.acousticHeard) {
            visibleToActorIds.push(observerId)
            if (!scene.actorTranscripts[observerId]) {
                scene.actorTranscripts[observerId] = []
            }
            scene.actorTranscripts[observerId].push(transformed)
        }
    }

    visibleToActorIds.sort()

    // 6. Commit settled turn and advance monotonic fencing epoch
    scene.fencingEpoch += 1
    scene.turnCount += 1
    scene.turnCursor =
        (scene.participantIds.indexOf(speakerId) + 1) %
        scene.participantIds.length

    const seq = scene.transcript.length + 1
    const entry: EpistemicTranscriptEntry = {
        seq,
        turnId,
        epoch: scene.fencingEpoch,
        speakerId,
        gmTurn: settledTurn,
        visibleToActorIds,
        perceptionsByActor,
        ...(spatialReceipt ? { spatialReceipt } : {}),
        timestamp: nowMs,
    }
    scene.transcript.push(entry)

    const committedRecord: TurnRecord = {
        turnId,
        epoch: scene.fencingEpoch,
        speakerId,
        status: 'COMMITTED',
        attempts,
        violations: [],
        transcriptSeq: seq,
    }
    scene.turnHistory.push(committedRecord)

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'step-scene-turn',
                dat: {
                    ok: true,
                    entry,
                    record: committedRecord,
                    fencingEpoch: scene.fencingEpoch,
                },
            },
        })
    }
    return cpy
}

/**
 * Atomic Scene Closure Teardown:
 * 1. Locks ingress (DRAINING) and aborts any lingering active 2PC locks.
 * 2. Drains final state deltas from all active voiceboxes.
 * 3. Commits surviving somatic/belief deltas back to 02.cast.unit and re-seals H_root.
 * 4. Purges ephemeral voicebox sessions and marks scene CLOSED (tombstoned).
 */
export const closeSceneConductor = async (
    cpy: ConductorModel,
    bal: ConductorBit,
    ste?: State,
): Promise<ConductorModel> => {
    const sceneId = bal?.idx || bal?.dat?.sceneId
    const scene = sceneId ? cpy.scenes[sceneId] : undefined

    if (!ste || !scene) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'close-scene-err',
                    dat: { ok: false, error: 'SCENE_NOT_FOUND' },
                },
            })
        }
        return cpy
    }

    if (scene.lifecycle === 'CLOSED') {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'close-scene',
                    dat: {
                        ok: true,
                        idempotent: true,
                        sceneId: scene.sceneId,
                        drainageReceipts: scene.drainageReceipts,
                    },
                },
            })
        }
        return cpy
    }

    const nowMs = bal?.dat?.nowMs ?? Date.now()
    scene.lifecycle = 'DRAINING'

    // Abort any uncommitted 2PC locks cleanly
    for (const tx of Object.values(scene.transactions)) {
        if (tx.status === 'PREPARED') {
            tx.status = 'ABORTED'
            tx.settledAt = nowMs
            tx.abortReason = 'SCENE_CLOSING'
        }
    }
    scene.activeLocks = {}

    const receipts: Record<string, VoiceboxDrainageReceipt> = {}
    let committedDeltaCount = 0

    for (const actorId of scene.participantIds) {
        const sessionId = scene.voiceboxSessionIds[actorId]
        const drainRes = await ste.hunt(ActVbx.DRAIN_VOICEBOX_SESSION, {
            idx: sessionId,
            dat: { nowMs },
        })
        const receipt: VoiceboxDrainageReceipt | undefined =
            drainRes?.vbxBit?.dat?.receipt
        if (receipt) {
            receipts[actorId] = receipt
            // Commit surviving canonical deltas back into 02.cast.unit
            for (const delta of receipt.proposedDeltas) {
                if (delta.kind === 'SOMATIC_DELTA') {
                    await ste.hunt(ActCst.UPDATE_SOMATIC_MASK, {
                        idx: actorId,
                        dat: delta.payload,
                    })
                    committedDeltaCount += 1
                } else if (delta.kind === 'BELIEF_DELTA') {
                    await ste.hunt(ActCst.UPDATE_BELIEF_RECORD, {
                        dat: {
                            holderId: actorId,
                            ...((delta.payload as Record<string, unknown>) ||
                                {}),
                        },
                    })
                    committedDeltaCount += 1
                }
            }
        }

        await ste.hunt(ActVbx.TEARDOWN_VOICEBOX_SESSION, {
            idx: sessionId,
            dat: { nowMs },
        })
    }

    // Seal closing H_root hash over updated canonical cast state
    const closingSeal = await ste.hunt(ActCst.SEAL_CAST_SNAPSHOT, {})
    const closingSnapshotHash: string =
        closingSeal?.cstBit?.dat?.stateSnapshotHash || scene.snapshotHash

    scene.drainageReceipts = receipts
    scene.snapshotHash = closingSnapshotHash
    scene.fencingEpoch += 1
    scene.lifecycle = 'CLOSED'
    scene.closedAt = nowMs

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'close-scene',
                dat: {
                    ok: true,
                    idempotent: false,
                    sceneId: scene.sceneId,
                    closingSnapshotHash,
                    committedDeltaCount,
                    drainageReceipts: receipts,
                },
            },
        })
    }
    return cpy
}

export const readScene = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    const sceneId = bal?.idx || bal?.dat?.sceneId
    const scene = sceneId ? cpy.scenes[sceneId] || null : null

    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'read-scene',
                dat: { ok: scene !== null, scene },
            },
        })
    }
    return cpy
}

export const getActorTranscript = (
    cpy: ConductorModel,
    bal: ConductorBit,
    _ste?: State,
) => {
    const sceneId = bal?.dat?.sceneId || bal?.idx
    const actorId = bal?.dat?.actorId || bal?.src
    const scene = sceneId ? cpy.scenes[sceneId] : undefined

    if (!scene || !actorId) {
        if (bal?.slv != null) {
            bal.slv({
                cndBit: {
                    idx: 'get-actor-transcript-err',
                    dat: {
                        ok: false,
                        error: 'UNKNOWN_SCENE_OR_ACTOR',
                        entries: [],
                    },
                },
            })
        }
        return cpy
    }

    const entries = [...(scene.actorTranscripts[actorId] || [])]
    if (bal?.slv != null) {
        bal.slv({
            cndBit: {
                idx: 'get-actor-transcript',
                dat: { ok: true, sceneId, actorId, entries },
                lst: entries,
            },
        })
    }
    return cpy
}
