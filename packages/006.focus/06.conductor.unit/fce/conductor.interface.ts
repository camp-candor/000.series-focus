import type {
    FacingSector,
    PackedAxialCell,
} from '../../03.hexmap.unit/fce/hexmap.interface.js'
import type {
    AirlockViolationReceipt,
    CompiledActorContext,
} from '../../04.airlock.unit/fce/airlock.interface.js'
import type {
    CharacterTurnEnvelope,
    TransformedObserverPercept,
} from '../../04.airlock.unit/fce/utterance.interface.js'
import type {
    VoiceboxDrainageReceipt,
    VoiceboxRunnerMode,
    VoiceboxSessionId,
    VoiceboxTokenLeash,
} from '../../05.voicebox.unit/fce/voicebox.interface.js'

export type SceneLifecycleState =
    'IDLE' | 'PROVISIONING' | 'ACTIVE' | 'DRAINING' | 'CLOSED'

/** Strictly increasing integer fencing token incremented on every committed scene transition. */
export type MonotonicEpoch = number

/** Ordered chain of actor or coordinator IDs that have touched a message. */
export type CallStackTrace = string[]

/**
 * Local turn envelope carried through the mediated loop. Carries the canonical
 * CharacterTurnEnvelope plus optional acoustic energy (centi-decibels) and an
 * optional spatial move proposal consumed by 03.hexmap.unit adjudication.
 */
export type ConductorTurn = Omit<
    CharacterTurnEnvelope,
    'proposedSpatialIntent'
> & {
    vocalEnergyCdB?: number
    proposedSpatialIntent?: unknown
}

export interface DivergenceCounter {
    turnId: string
    speakerId: string
    consecutiveFailures: number
    maxRetriesPerTurn: number
    tripped: boolean
    lastViolations: AirlockViolationReceipt[]
}

export interface EpistemicTranscriptEntry {
    seq: number
    turnId: string
    epoch: MonotonicEpoch
    speakerId: string
    /** Full GM/showrunner-only raw turn (includes cameraParenthetical). */
    gmTurn: ConductorTurn
    /** Sorted list of actor IDs permitted to observe at least one channel (optical or acoustic) of this turn. */
    visibleToActorIds: string[]
    /** Observer-specific sanitized perceptions keyed by observerId. */
    perceptionsByActor: Record<string, TransformedObserverPercept>
    /** Spatial move receipt if the speaker proposed and executed a legal hex move. */
    spatialReceipt?: {
        ok: boolean
        fromCell: PackedAxialCell
        toCell: PackedAxialCell
        reason?: string
    }
    timestamp: number
}

export interface TurnRecord {
    turnId: string
    epoch: MonotonicEpoch
    speakerId: string
    status: 'COMMITTED' | 'CIRCUIT_BREAKER_HALTED' | 'EPOCH_CONFLICT' | 'ERROR'
    attempts: number
    violations: AirlockViolationReceipt[]
    transcriptSeq?: number
    errorCode?: string
    detail?: string
}

export type TwoPhaseStatus = 'PREPARED' | 'COMMITTED' | 'ABORTED'

export interface TwoPhaseTx {
    txId: string
    sceneId: string
    /** Alphanumerically sorted participant actorIds (canonical global lock order). */
    sortedActorIds: string[]
    expectedEpoch: MonotonicEpoch
    intentKind: string
    payload: Record<string, unknown>
    status: TwoPhaseStatus
    preparedAt: number
    settledAt: number | null
    abortReason?: string
}

export interface SceneParticipantPlacement {
    actorId: string
    q: number
    r: number
    facing: FacingSector
}

export interface SceneState {
    sceneId: string
    roomId: string
    lifecycle: SceneLifecycleState
    snapshotHash: string
    fencingEpoch: MonotonicEpoch
    participantIds: string[]
    voiceboxSessionIds: Record<string, VoiceboxSessionId>
    turnCursor: number
    turnCount: number
    maxTurnsPerScene: number
    maxRetriesPerTurn: number
    transcript: EpistemicTranscriptEntry[]
    /** Per-actor observable transcript log keyed by actorId (contains ONLY transformed percepts). */
    actorTranscripts: Record<string, TransformedObserverPercept[]>
    turnHistory: TurnRecord[]
    divergenceLog: DivergenceCounter[]
    /** Active exclusive write leases keyed by actorId -> txId. */
    activeLocks: Record<string, string>
    transactions: Record<string, TwoPhaseTx>
    drainageReceipts: Record<string, VoiceboxDrainageReceipt>
    createdAt: number
    closedAt: number | null
}

export interface StartScenePayload {
    sceneId: string
    roomId: string
    participants: SceneParticipantPlacement[]
    maxTurnsPerScene?: number
    maxRetriesPerTurn?: number
    tokenLeash?: Partial<VoiceboxTokenLeash>
    nowMs?: number
}

export interface StepSceneTurnPayload {
    sceneId: string
    speakerId?: string
    stimulus?: string
    expectedEpoch?: MonotonicEpoch
    callStack?: CallStackTrace
    mode?: VoiceboxRunnerMode
    /** Deterministic turn producer for local testing or custom runner integration. */
    turnGenerator?: (input: {
        scene: SceneState
        speakerId: string
        compiledContext: CompiledActorContext
        stimulus: string
        attempt: number
        turnId: string
    }) => ConductorTurn
    endpointUrl?: string
    fetchImpl?: typeof fetch
    seed?: string
    nowMs?: number
}

export default interface Conductor {
    idx: string
    scenes: Record<string, SceneState>
    defaultMaxTurnsPerScene: number
    defaultMaxRetriesPerTurn: number
}
