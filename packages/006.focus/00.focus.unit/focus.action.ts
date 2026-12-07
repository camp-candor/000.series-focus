import { Action } from '../99.core/interface/action.interface.js'
import FocusBit from './fce/focus.bit.js'

// focus actions

export const INIT_FOCUS = '[Focus action] Init Focus'
export class InitFocus implements Action {
    readonly type = INIT_FOCUS
    constructor(public bale: FocusBit) {}
}

export const UPDATE_FOCUS = '[Focus action] Update Focus'
export class UpdateFocus implements Action {
    readonly type = UPDATE_FOCUS
    constructor(public bale: FocusBit) {}
}

export const TEST_FOCUS = '[Test action] Test Focus'
export class TestFocus implements Action {
    readonly type = TEST_FOCUS
    constructor(public bale: FocusBit) {}
}

export const INTELLECT_FOCUS = '[Intellect action] Intellect Focus'
export class IntellectFocus implements Action {
    readonly type = INTELLECT_FOCUS
    constructor(public bale: FocusBit) {}
}

export const VISION_FOCUS = '[Vision action] Vision Focus'
export class VisionFocus implements Action {
    readonly type = VISION_FOCUS
    constructor(public bale: FocusBit) {}
}

export const LIST_FOCUS = '[List action] List Focus'
export class ListFocus implements Action {
    readonly type = LIST_FOCUS
    constructor(public bale: FocusBit) {}
}

export const SYNC_FOCUS_HEX = '[Focus action] Sync Focus Hex'
export class SyncFocusHex implements Action {
    readonly type = SYNC_FOCUS_HEX
    constructor(public bale: FocusBit) {}
}

export type Actions =
    | InitFocus
    | UpdateFocus
    | TestFocus
    | IntellectFocus
    | VisionFocus
    | ListFocus
    | SyncFocusHex
