import type { Action } from '../99.core/interface/action.interface.js'
import type HexmapBit from './fce/hexmap.bit.js'

export const INIT_HEXMAP = '[Hexmap action] Init Hexmap'
export class InitHexmap implements Action {
    readonly type = INIT_HEXMAP
    constructor(public bale: HexmapBit) {}
}

export const CREATE_ROOM = '[Hexmap action] Create Room'
export class CreateRoom implements Action {
    readonly type = CREATE_ROOM
    constructor(public bale: HexmapBit) {}
}

export const UPSERT_PORTAL = '[Hexmap action] Upsert Portal'
export class UpsertPortal implements Action {
    readonly type = UPSERT_PORTAL
    constructor(public bale: HexmapBit) {}
}

export const PLACE_ACTOR = '[Hexmap action] Place Actor'
export class PlaceActor implements Action {
    readonly type = PLACE_ACTOR
    constructor(public bale: HexmapBit) {}
}

export const ADJUDICATE_MOVE_INTENT = '[Hexmap action] Adjudicate Move Intent'
export class AdjudicateMoveIntent implements Action {
    readonly type = ADJUDICATE_MOVE_INTENT
    constructor(public bale: HexmapBit) {}
}

export const READ_ROOM = '[Hexmap action] Read Room'
export class ReadRoom implements Action {
    readonly type = READ_ROOM
    constructor(public bale: HexmapBit) {}
}

export const EVALUATE_PATH = '[Hexmap action] Evaluate Path'
export class EvaluatePath implements Action {
    readonly type = EVALUATE_PATH
    constructor(public bale: HexmapBit) {}
}

export const EVALUATE_LOS = '[Hexmap action] Evaluate Los'
export class EvaluateLos implements Action {
    readonly type = EVALUATE_LOS
    constructor(public bale: HexmapBit) {}
}

export const EVALUATE_WITNESS_SWEEP = '[Hexmap action] Evaluate Witness Sweep'
export class EvaluateWitnessSweep implements Action {
    readonly type = EVALUATE_WITNESS_SWEEP
    constructor(public bale: HexmapBit) {}
}

export type Actions =
    | InitHexmap
    | CreateRoom
    | UpsertPortal
    | PlaceActor
    | AdjudicateMoveIntent
    | ReadRoom
    | EvaluatePath
    | EvaluateLos
    | EvaluateWitnessSweep
