import type { Action } from '../99.core/interface/action.interface.js'
import type CastBit from './fce/cast.bit.js'

export const INIT_CAST = '[Cast action] Init Cast'
export class InitCast implements Action {
    readonly type = INIT_CAST
    constructor(public bale: CastBit) {}
}

export const REGISTER_ACTOR = '[Cast action] Register Actor'
export class RegisterActor implements Action {
    readonly type = REGISTER_ACTOR
    constructor(public bale: CastBit) {}
}

export const READ_ACTOR = '[Cast action] Read Actor'
export class ReadActor implements Action {
    readonly type = READ_ACTOR
    constructor(public bale: CastBit) {}
}

export const UPDATE_SOMATIC_MASK = '[Cast action] Update Somatic Mask'
export class UpdateSomaticMask implements Action {
    readonly type = UPDATE_SOMATIC_MASK
    constructor(public bale: CastBit) {}
}

export const REGISTER_MYSTERY = '[Cast action] Register Mystery'
export class RegisterMystery implements Action {
    readonly type = REGISTER_MYSTERY
    constructor(public bale: CastBit) {}
}

export const LIST_ACTORS = '[Cast action] List Actors'
export class ListActors implements Action {
    readonly type = LIST_ACTORS
    constructor(public bale: CastBit) {}
}

export const SEAL_CAST_SNAPSHOT = '[Cast action] Seal Cast Snapshot'
export class SealCastSnapshot implements Action {
    readonly type = SEAL_CAST_SNAPSHOT
    constructor(public bale: CastBit) {}
}

export const PURGE_CAST = '[Cast action] Purge Cast'
export class PurgeCast implements Action {
    readonly type = PURGE_CAST
    constructor(public bale: CastBit) {}
}

export const UPDATE_BELIEF_RECORD = '[Cast action] Update Belief Record'
export class UpdateBeliefRecord implements Action {
    readonly type = UPDATE_BELIEF_RECORD
    constructor(public bale: CastBit) {}
}

export const OVERRIDE_HORIZON = '[Cast action] Override Horizon'
export class OverrideHorizon implements Action {
    readonly type = OVERRIDE_HORIZON
    constructor(public bale: CastBit) {}
}

export type Actions =
    | InitCast
    | RegisterActor
    | ReadActor
    | UpdateSomaticMask
    | RegisterMystery
    | ListActors
    | SealCastSnapshot
    | PurgeCast
    | UpdateBeliefRecord
    | OverrideHorizon
