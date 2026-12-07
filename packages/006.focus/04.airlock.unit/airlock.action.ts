import type { Action } from '../99.core/interface/action.interface.js'
import type AirlockBit from './fce/airlock.bit.js'

export const INIT_AIRLOCK = '[Airlock action] Init Airlock'
export class InitAirlock implements Action {
    readonly type = INIT_AIRLOCK
    constructor(public bale: AirlockBit) {}
}

export const COMPILE_ACTOR_CONTEXT = '[Airlock action] Compile Actor Context'
export class CompileActorContext implements Action {
    readonly type = COMPILE_ACTOR_CONTEXT
    constructor(public bale: AirlockBit) {}
}

export const LINT_SOMATIC_TURN = '[Airlock action] Lint Somatic Turn'
export class LintSomaticTurn implements Action {
    readonly type = LINT_SOMATIC_TURN
    constructor(public bale: AirlockBit) {}
}

export const SCAN_EPISTEMIC_LEAK = '[Airlock action] Scan Epistemic Leak'
export class ScanEpistemicLeak implements Action {
    readonly type = SCAN_EPISTEMIC_LEAK
    constructor(public bale: AirlockBit) {}
}

export const TRANSFORM_FOR_OBSERVER = '[Airlock action] Transform For Observer'
export class TransformForObserver implements Action {
    readonly type = TRANSFORM_FOR_OBSERVER
    constructor(public bale: AirlockBit) {}
}

export const READ_VIOLATIONS = '[Airlock action] Read Violations'
export class ReadViolations implements Action {
    readonly type = READ_VIOLATIONS
    constructor(public bale: AirlockBit) {}
}

export const CLEAR_VIOLATIONS = '[Airlock action] Clear Violations'
export class ClearViolations implements Action {
    readonly type = CLEAR_VIOLATIONS
    constructor(public bale: AirlockBit) {}
}

export type Actions =
    | InitAirlock
    | CompileActorContext
    | LintSomaticTurn
    | ScanEpistemicLeak
    | TransformForObserver
    | ReadViolations
    | ClearViolations
