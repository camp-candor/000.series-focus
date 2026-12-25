import type { Action } from '../99.core/interface/action.interface.js'
import type SpokeBit from './fce/spoke.bit.js'

export const INIT_SPOKE = '[Spoke action] Init Spoke'
export class InitSpoke implements Action {
    readonly type = INIT_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const VALIDATE_INGRESS_SPOKE = '[Spoke action] Validate Ingress Spoke'
export class ValidateIngressSpoke implements Action {
    readonly type = VALIDATE_INGRESS_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const HEALTH_SPOKE = '[Spoke action] Health Spoke'
export class HealthSpoke implements Action {
    readonly type = HEALTH_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const ANCHOR_SPOKE = '[Spoke action] Anchor Spoke'
export class AnchorSpoke implements Action {
    readonly type = ANCHOR_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const VERIFY_PROVENANCE_SPOKE = '[Spoke action] Verify Provenance Spoke'
export class VerifyProvenanceSpoke implements Action {
    readonly type = VERIFY_PROVENANCE_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const SCRIM_TURN_SPOKE = '[Spoke action] Scrim Turn Spoke'
export class ScrimTurnSpoke implements Action {
    readonly type = SCRIM_TURN_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const TOGGLE_SPOKE = '[Spoke action] Toggle Spoke'
export class ToggleSpoke implements Action {
    readonly type = TOGGLE_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const PREPARE_SPOKE_SETTLEMENT =
    '[Spoke action] Prepare Spoke Settlement'
export class PrepareSpokeSettlement implements Action {
    readonly type = PREPARE_SPOKE_SETTLEMENT
    constructor(public bale: SpokeBit) {}
}

export const COMMIT_SPOKE_SETTLEMENT = '[Spoke action] Commit Spoke Settlement'
export class CommitSpokeSettlement implements Action {
    readonly type = COMMIT_SPOKE_SETTLEMENT
    constructor(public bale: SpokeBit) {}
}

export const LIST_SPOKE_SETTLEMENTS = '[Spoke action] List Spoke Settlements'
export class ListSpokeSettlements implements Action {
    readonly type = LIST_SPOKE_SETTLEMENTS
    constructor(public bale: SpokeBit) {}
}

export const START_LOOPBACK_SPOKE = '[Spoke action] Start Loopback Spoke'
export class StartLoopbackSpoke implements Action {
    readonly type = START_LOOPBACK_SPOKE
    constructor(public bale: SpokeBit) {}
}

export const STOP_LOOPBACK_SPOKE = '[Spoke action] Stop Loopback Spoke'
export class StopLoopbackSpoke implements Action {
    readonly type = STOP_LOOPBACK_SPOKE
    constructor(public bale: SpokeBit) {}
}

export type Actions =
    | InitSpoke
    | ValidateIngressSpoke
    | HealthSpoke
    | AnchorSpoke
    | VerifyProvenanceSpoke
    | ScrimTurnSpoke
    | ToggleSpoke
    | PrepareSpokeSettlement
    | CommitSpokeSettlement
    | ListSpokeSettlements
    | StartLoopbackSpoke
    | StopLoopbackSpoke
