import type { Action } from '../99.core/interface/action.interface.js'
import type ConductorBit from './fce/conductor.bit.js'

export const INIT_CONDUCTOR = '[Conductor action] Init Conductor'
export class InitConductor implements Action {
    readonly type = INIT_CONDUCTOR
    constructor(public bale: ConductorBit) {}
}

export const START_SCENE_CONDUCTOR = '[Conductor action] Start Scene Conductor'
export class StartSceneConductor implements Action {
    readonly type = START_SCENE_CONDUCTOR
    constructor(public bale: ConductorBit) {}
}

export const STEP_SCENE_TURN = '[Conductor action] Step Scene Turn'
export class StepSceneTurn implements Action {
    readonly type = STEP_SCENE_TURN
    constructor(public bale: ConductorBit) {}
}

export const CLOSE_SCENE_CONDUCTOR = '[Conductor action] Close Scene Conductor'
export class CloseSceneConductor implements Action {
    readonly type = CLOSE_SCENE_CONDUCTOR
    constructor(public bale: ConductorBit) {}
}

export const READ_SCENE = '[Conductor action] Read Scene'
export class ReadScene implements Action {
    readonly type = READ_SCENE
    constructor(public bale: ConductorBit) {}
}

export const GET_ACTOR_TRANSCRIPT = '[Conductor action] Get Actor Transcript'
export class GetActorTranscript implements Action {
    readonly type = GET_ACTOR_TRANSCRIPT
    constructor(public bale: ConductorBit) {}
}

export const VERIFY_CALL_STACK = '[Conductor action] Verify Call Stack'
export class VerifyCallStack implements Action {
    readonly type = VERIFY_CALL_STACK
    constructor(public bale: ConductorBit) {}
}

export const PREPARE_SHARED_INTENT = '[Conductor action] Prepare Shared Intent'
export class PrepareSharedIntent implements Action {
    readonly type = PREPARE_SHARED_INTENT
    constructor(public bale: ConductorBit) {}
}

export const COMMIT_SHARED_INTENT = '[Conductor action] Commit Shared Intent'
export class CommitSharedIntent implements Action {
    readonly type = COMMIT_SHARED_INTENT
    constructor(public bale: ConductorBit) {}
}

export const ABORT_SHARED_INTENT = '[Conductor action] Abort Shared Intent'
export class AbortSharedIntent implements Action {
    readonly type = ABORT_SHARED_INTENT
    constructor(public bale: ConductorBit) {}
}

export type Actions =
    | InitConductor
    | StartSceneConductor
    | StepSceneTurn
    | CloseSceneConductor
    | ReadScene
    | GetActorTranscript
    | VerifyCallStack
    | PrepareSharedIntent
    | CommitSharedIntent
    | AbortSharedIntent
