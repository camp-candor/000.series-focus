import type { Action } from '../99.core/interface/action.interface.js'
import type VoiceboxBit from './fce/voicebox.bit.js'

export const INIT_VOICEBOX = '[Voicebox action] Init Voicebox'
export class InitVoicebox implements Action {
    readonly type = INIT_VOICEBOX
    constructor(public bale: VoiceboxBit) {}
}

export const SPAWN_VOICEBOX_SESSION = '[Voicebox action] Spawn Voicebox Session'
export class SpawnVoiceboxSession implements Action {
    readonly type = SPAWN_VOICEBOX_SESSION
    constructor(public bale: VoiceboxBit) {}
}

export const READ_VOICEBOX_SESSION = '[Voicebox action] Read Voicebox Session'
export class ReadVoiceboxSession implements Action {
    readonly type = READ_VOICEBOX_SESSION
    constructor(public bale: VoiceboxBit) {}
}

export const LIST_VOICEBOX_SESSIONS = '[Voicebox action] List Voicebox Sessions'
export class ListVoiceboxSessions implements Action {
    readonly type = LIST_VOICEBOX_SESSIONS
    constructor(public bale: VoiceboxBit) {}
}

export const VALIDATE_SCOPED_TOOL_INTENT =
    '[Voicebox action] Validate Scoped Tool Intent'
export class ValidateScopedToolIntent implements Action {
    readonly type = VALIDATE_SCOPED_TOOL_INTENT
    constructor(public bale: VoiceboxBit) {}
}

export const INVOKE_VOICEBOX_TURN = '[Voicebox action] Invoke Voicebox Turn'
export class InvokeVoiceboxTurn implements Action {
    readonly type = INVOKE_VOICEBOX_TURN
    constructor(public bale: VoiceboxBit) {}
}

export const DRAIN_VOICEBOX_SESSION = '[Voicebox action] Drain Voicebox Session'
export class DrainVoiceboxSession implements Action {
    readonly type = DRAIN_VOICEBOX_SESSION
    constructor(public bale: VoiceboxBit) {}
}

export const TEARDOWN_VOICEBOX_SESSION =
    '[Voicebox action] Teardown Voicebox Session'
export class TeardownVoiceboxSession implements Action {
    readonly type = TEARDOWN_VOICEBOX_SESSION
    constructor(public bale: VoiceboxBit) {}
}

export type Actions =
    | InitVoicebox
    | SpawnVoiceboxSession
    | ReadVoiceboxSession
    | ListVoiceboxSessions
    | ValidateScopedToolIntent
    | InvokeVoiceboxTurn
    | DrainVoiceboxSession
    | TeardownVoiceboxSession
