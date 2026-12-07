var sim: {
    hunt: (typ: string, obj?: any) => Promise<any>
    state: any
} = {
    hunt: null as any,
    state: null,
}

sim.hunt = (typ, obj) => {
    return host(obj, typ)
}

var host = (obj: any, typ: string) => {
    init()

    var slv: (value?: any) => void
    const promo = new Promise((rslv) => (slv = rslv))

    if (obj == null) obj = {}
    if (obj.slv == null) obj.slv = (val0: any) => slv(val0)

    sim.state.dispatch({ type: typ, bale: obj })
    return promo
}

var init = () => {
    if (sim.state != null) return
    sim.state = new State()
    sim.state.pivot = sim
    sim.state.hunt = sim.hunt
    for (var k in Import.list) new Import.list[k](sim.state)
}

import * as Import from './BEE.js'
import State from './99.core/state.js'

export * as ActFoc from './00.focus.unit/focus.action.js'
export * as ActCst from './02.cast.unit/cast.action.js'
export * as ActHex from './03.hexmap.unit/hexmap.action.js'
export * as ActAir from './04.airlock.unit/airlock.action.js'
export * as ActVbx from './05.voicebox.unit/voicebox.action.js'
export * as ActCnd from './06.conductor.unit/conductor.action.js'
export type {
    ActorDossier,
    SomaticVector,
    InventorySlot,
    VoiceRailProfile,
    EscalationCeiling,
    RefusalVector,
} from './02.cast.unit/fce/dossier.interface.js'
export { EpistemicHorizonEnum } from './02.cast.unit/fce/belief.interface.js'
export type {
    BeliefRecord,
    BeliefSourceType,
    UnresolvedMysteryContract,
} from './02.cast.unit/fce/belief.interface.js'
export type {
    AxialCoord,
    FacingSector,
    HexCell,
    PackedAxialCell,
    PortalOccluder,
    PortalState,
    ActorPlacement,
    RoomLattice,
    PathResult,
} from './03.hexmap.unit/fce/hexmap.interface.js'
export type {
    PerceptCandidate,
    PerceptChannel,
} from './03.hexmap.unit/fce/percept.interface.js'
export {
    packAxial,
    unpackAxial,
    hexDistance,
    hasLineOfSight,
    resolveFacingCone,
    evaluatePathPure,
} from './03.hexmap.unit/buz/geometry.buzz.js'
export { evaluateWitnessSweepPure } from './03.hexmap.unit/buz/acoustic.buzz.js'
export { resolveDisplacement } from './03.hexmap.unit/buz/hexmap.buzz.js'
export type {
    CharacterTurnEnvelope,
    AcousticClarity,
    TransformedObserverPercept,
} from './04.airlock.unit/fce/utterance.interface.js'
export type {
    AirlockViolationCode,
    AirlockViolationReceipt,
    CompiledActorContext,
    CompileActorContextInput,
    AirlockLintResult,
} from './04.airlock.unit/fce/airlock.interface.js'
export type { default as Airlock } from './04.airlock.unit/fce/airlock.interface.js'
export {
    escapeXmlData,
    compileActorContextPure,
} from './04.airlock.unit/buz/scrubber.buzz.js'
export {
    lintSomaticTurnPure,
    scanEpistemicLeakPure,
} from './04.airlock.unit/buz/linter.buzz.js'
export { transformForObserverPure } from './04.airlock.unit/buz/transformer.buzz.js'
export type {
    VoiceboxSessionId,
    VoiceboxSessionStatus,
    VoiceboxRunnerMode,
    AllowedActorToolName,
    SessionPersonaEnvelope,
    VoiceboxTokenLeash,
    ActorCapabilityToken,
    ScopedToolIntent,
    ScopedToolValidationResult,
    VoiceboxDrainageReceipt,
    VoiceboxSessionDescriptor,
    LocalTurnExecutionResult,
} from './05.voicebox.unit/fce/voicebox.interface.js'
export {
    deriveVoiceboxSessionId,
    mintActorCapabilityToken,
    computeTranscriptDigest,
    validateScopedToolIntentPure,
} from './05.voicebox.unit/buz/voicebox.buzz.js'
export { estimateTokenCount } from './05.voicebox.unit/buz/local-runner.buzz.js'
export type {
    SceneLifecycleState,
    MonotonicEpoch,
    CallStackTrace,
    ConductorTurn,
    DivergenceCounter,
    EpistemicTranscriptEntry,
    TurnRecord,
    TwoPhaseStatus,
    TwoPhaseTx,
    SceneParticipantPlacement,
    SceneState,
    StartScenePayload,
    StepSceneTurnPayload,
} from './06.conductor.unit/fce/conductor.interface.js'
export type { default as Conductor } from './06.conductor.unit/fce/conductor.interface.js'
export {
    verifyCallStackPure,
    sortLockOrder,
} from './06.conductor.unit/buz/mutex.buzz.js'
export {
    DEFAULT_MAX_RETRIES_PER_TURN,
    DEFAULT_MAX_TURNS_PER_SCENE,
    verifyFencingEpoch,
    verifySceneTurnCeiling,
    clampMaxRetriesPerTurn,
    createDivergenceCounter,
    recordDivergenceFailure,
} from './06.conductor.unit/buz/circuit.buzz.js'
export default sim
