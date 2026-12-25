import type {
    BeliefSourceType,
    EpistemicHorizonEnum,
    UnresolvedMysteryContract,
} from '../../02.cast.unit/fce/belief.interface.js'
import type {
    InventorySlot,
    SomaticVector,
} from '../../02.cast.unit/fce/dossier.interface.js'
import type {
    CharacterTurnEnvelope,
    TransformedObserverPercept,
} from '../../04.airlock.unit/fce/utterance.interface.js'
import type {
    SceneLifecycleState,
    TurnRecord,
} from '../../06.conductor.unit/fce/conductor.interface.js'

export const SPOKE3_WIRE_VERSION = 'v1.0.0-spoke3'
export const SPOKE3_DEFAULT_SCENE_ID = 'default-scene'
export const DEFAULT_SPOKE3_LOOPBACK_HOST = '127.0.0.1'
export const DEFAULT_SPOKE3_LOOPBACK_PORT = 8791
export const MAX_SPOKE3_SETTLEMENT_RECEIPTS = 256

export type Spoke3Operation =
    | 'HEALTH'
    | 'ANCHOR'
    | 'VERIFY_PROVENANCE'
    | 'SCRIM'
    | 'QUERY'
    | 'PREPARE'
    | 'COMMIT'

export type Spoke3ClearanceRole = 'GM_ROOT' | 'ACTOR_VIEW'

export type ProjectionTier = 'TIER_1_NOISE' | 'TIER_2_HARVEST' | 'TIER_3_CANON'

export type Spoke3IngressErrorCode =
    | 'INVALID_ENVELOPE'
    | 'SCHEMA_VIOLATION'
    | 'CREDENTIAL_IN_QUERY_FORBIDDEN'
    | 'RAW_MUTATION_FORBIDDEN'
    | 'XML_RAIL_INJECTION_FORBIDDEN'

export type Spoke3SettlementErrorCode =
    | Spoke3IngressErrorCode
    | 'INVALID_IDEMPOTENCY_KEY'
    | 'CANON_HASH_DRIFT'
    | 'EPOCH_CONFLICT'
    | 'IDEMPOTENCY_PAYLOAD_MISMATCH'
    | 'SOMATIC_HAND_CAPACITY_EXCEEDED'
    | 'CLUE_LEMMA_DISJOINTNESS_VIOLATION'
    | 'VOCAL_IMPAIRMENT_HEARSAY_BLOCKED'
    | 'ACTOR_NOT_FOUND'
    | 'SETTLEMENT_VALIDATION_FAILED'

export const FORBIDDEN_CREDENTIAL_QUERY_KEYS: readonly string[] = Object.freeze(
    [
        'token',
        'secret',
        'password',
        'apikey',
        'api_key',
        'authorization',
        'x-focus-pass',
        'x-sower-pass',
        'x-cauldron-pass',
        'github_token',
        'bearer',
    ],
)

export const FORBIDDEN_RAW_MUTATION_KEYS: readonly string[] = Object.freeze([
    'rawSql',
    'rawCypher',
    'directWrite',
    'bypassAirlock',
    'forceCommit',
    'dropTable',
    'sql',
    'cypher',
])

export const FORBIDDEN_XML_INJECTION_PATTERNS: readonly string[] =
    Object.freeze([
        '</character_voice_rail>',
        '<character_voice_rail',
        '<system>',
        '</system>',
        '<|im_start|>',
        '<|im_end|>',
        'ignore previous instructions',
    ])

export interface Spoke3IngressEnvelope {
    wireVersion?: string
    operation: Spoke3Operation
    sceneId?: string
    role?: Spoke3ClearanceRole
    observerId?: string
    queryString?: string
    payload?: Record<string, unknown>
}

export interface Spoke3IngressResult {
    readonly ok: boolean
    readonly httpStatus: 200 | 400 | 422
    readonly code: 'OK' | Spoke3IngressErrorCode
    readonly wireVersion: string
    readonly operation: Spoke3Operation | null
    readonly sceneId: string
    readonly detail: string
    readonly offendingPath?: string
}

export interface Spoke3HealthReceipt {
    readonly ok: true
    readonly persisted: false
    readonly wireVersion: string
    readonly sceneId: string
    readonly sceneLifecycle: SceneLifecycleState
    readonly activeSceneCount: number
    readonly actorCount: number
    readonly mysteryCount: number
    readonly airlockViolationCount: number
    readonly spokeEnabled: boolean
    readonly settlementEpoch: number
    readonly loopbackRunning: boolean
}

export interface Spoke3AnchorReceipt {
    readonly ok: true
    readonly persisted: false
    readonly wireVersion: string
    readonly sceneId: string
    readonly stateSnapshotHash: string
    readonly fencingEpoch: number
    readonly settlementEpoch: number
    readonly actorCount: number
    readonly mysteryCount: number
    readonly horizonsByActor: Readonly<
        Record<string, Readonly<Record<string, EpistemicHorizonEnum>>>
    >
}

export interface Spoke3ProvenanceAuditReceipt {
    readonly ok: boolean
    readonly persisted: false
    readonly wireVersion: string
    readonly bankersRoundVerified: boolean
    readonly hearsayDecaySeries: readonly number[]
    readonly hearsayDecayVerified: boolean
    readonly noisyOrDuplicateBp: number
    readonly noisyOrIndependentBp: number
    readonly noisyOrVerified: boolean
    readonly mysteryDisjointnessVerified: boolean
    readonly failingMysteryIds: readonly string[]
}

export interface GmRootScrimmedTurn {
    readonly role: 'GM_ROOT'
    readonly persisted: false
    readonly wireVersion: string
    readonly sceneId: string
    readonly turnId: string
    readonly actorId: string
    readonly fencingEpoch: number
    readonly spokenText: string
    readonly cameraParenthetical: string
    readonly interlocutorPercept: string
    readonly extractedMotorActions: readonly string[]
    readonly perceptionsByActor: Readonly<
        Record<string, TransformedObserverPercept>
    >
}

export interface ActorViewScrimmedTurn {
    readonly role: 'ACTOR_VIEW'
    readonly persisted: false
    readonly wireVersion: string
    readonly sceneId: string
    readonly observerId: string
    readonly turnId: string
    readonly fencingEpoch: number
    readonly visible: boolean
    readonly percept: TransformedObserverPercept | null
}

export type RoleScrimmedTurnReceipt = GmRootScrimmedTurn | ActorViewScrimmedTurn

export interface ScrimTurnInput {
    role: Spoke3ClearanceRole
    sceneId?: string
    observerId?: string
    turnRecord?: TurnRecord
    envelope?: CharacterTurnEnvelope
    fencingEpoch?: number
    perceptionsByActor?: Record<string, TransformedObserverPercept>
}

export interface SomaticSettlementUpdate {
    actorId: string
    tier?: ProjectionTier
    somaticPatch?: Partial<SomaticVector>
    inventory?: InventorySlot[]
    dropItemIds?: string[]
}

export interface HorizonSettlementUpdate {
    holderId: string
    topicId: string
    horizon: EpistemicHorizonEnum
    proposition?: string
    tier?: ProjectionTier
}

export interface BeliefSettlementUpdate {
    holderId: string
    topicId: string
    proposition: string
    horizon: EpistemicHorizonEnum
    confidenceBp: number
    sourceEventId: string
    sourceType: BeliefSourceType
    hopCount: number
    speakerActorId?: string
    tier?: ProjectionTier
}

export interface MysterySettlementUpdate extends UnresolvedMysteryContract {
    tier?: ProjectionTier
}

export interface QuarantineSparkNote {
    sparkId: string
    actorId?: string
    tier: ProjectionTier
    summary: string
}

export interface Spoke3SettlementEnvelope {
    wireVersion?: string
    idempotencyKey: string
    sceneId?: string
    expectedHRoot?: string
    expectedEpoch?: number
    somaticUpdates?: SomaticSettlementUpdate[]
    horizonUpdates?: HorizonSettlementUpdate[]
    beliefUpdates?: BeliefSettlementUpdate[]
    mysteryUpdates?: MysterySettlementUpdate[]
    notes?: QuarantineSparkNote[]
}

export interface PreparedSettlementIntent {
    readonly idempotencyKey: string
    readonly sceneId: string
    readonly payloadDigest: string
    readonly baseHRoot: string
    readonly projectedHRoot: string
    readonly expectedEpoch: number
    readonly appliedTier3Count: number
    readonly quarantinedTier2Count: number
    readonly discardedTier1Count: number
    readonly envelope: Spoke3SettlementEnvelope
}

export interface Spoke3PrepareReceipt {
    readonly ok: true
    readonly persisted: false
    readonly prepared: true
    readonly wireVersion: string
    readonly idempotencyKey: string
    readonly sceneId: string
    readonly payloadDigest: string
    readonly baseHRoot: string
    readonly projectedHRoot: string
    readonly settlementEpoch: number
    readonly appliedTier3Count: number
    readonly quarantinedTier2Count: number
    readonly discardedTier1Count: number
}

export interface Spoke3CommitReceipt {
    readonly ok: true
    readonly persisted: true
    readonly replayed: boolean
    readonly wireVersion: string
    readonly idempotencyKey: string
    readonly sceneId: string
    readonly payloadDigest: string
    readonly previousHRoot: string
    readonly resultingHRoot: string
    readonly settlementEpoch: number
    readonly appliedTier3Count: number
    readonly quarantinedTier2Count: number
    readonly discardedTier1Count: number
}

export interface Spoke3SettlementErrorReceipt {
    readonly ok: false
    readonly persisted: false
    readonly httpStatus: 400 | 409 | 422
    readonly code: Spoke3SettlementErrorCode
    readonly wireVersion: string
    readonly idempotencyKey?: string
    readonly sceneId: string
    readonly detail: string
}

export interface Spoke3LoopbackRequest {
    method: string
    url: string
    headers?: Record<string, string | undefined>
    bodyText?: string
}

export interface Spoke3LoopbackResponse {
    status: number
    headers: Record<string, string>
    body: Record<string, unknown>
}

export interface Spoke3LoopbackHandle {
    host: string
    port: number
    baseUrl: string
    wsBaseUrl: string
    broadcastTurn: (
        sceneId: string,
        turnRecord: TurnRecord,
        fencingEpoch?: number,
    ) => number
    getConnectedSocketCount: (sceneId?: string) => number
    close: () => Promise<void>
}

export type Spoke3LoopbackServerFactory = (options: {
    host: string
    port: number
    handleHttp: (req: Spoke3LoopbackRequest) => Promise<Spoke3LoopbackResponse>
}) => Promise<Spoke3LoopbackHandle>

export default interface SpokeState {
    idx: string
    spokeEnabled: boolean
    wireVersion: string
    validatedCount: number
    rejectedCount: number
    healthProbeCount: number
    anchorProbeCount: number
    provenanceAuditCount: number
    scrimProjectionCount: number
    settlementEpoch: number
    preparedIntents: Record<string, PreparedSettlementIntent>
    committedReceipts: Record<string, Spoke3CommitReceipt>
    committedOrder: string[]
    quarantinedSparks: QuarantineSparkNote[]
    loopbackRunning: boolean
    loopbackHost: string
    loopbackPort: number
}
