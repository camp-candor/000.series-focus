import clone from 'clone-deep'
import * as Act from './voicebox.action.js'
import { VoiceboxModel } from './voicebox.model.js'
import * as Buzz from './voicebox.buzzer.js'
import type State from '../99.core/state.js'

const commit = (target: VoiceboxModel, next: VoiceboxModel): VoiceboxModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: VoiceboxModel = new VoiceboxModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.INIT_VOICEBOX:
            return commit(
                model,
                Buzz.initVoicebox(clone(model), act.bale, state),
            )

        case Act.SPAWN_VOICEBOX_SESSION:
            return commit(
                model,
                Buzz.spawnVoiceboxSession(clone(model), act.bale, state),
            )

        case Act.READ_VOICEBOX_SESSION:
            return commit(
                model,
                Buzz.readVoiceboxSession(clone(model), act.bale, state),
            )

        case Act.LIST_VOICEBOX_SESSIONS:
            return commit(
                model,
                Buzz.listVoiceboxSessions(clone(model), act.bale, state),
            )

        case Act.VALIDATE_SCOPED_TOOL_INTENT:
            return commit(
                model,
                Buzz.validateScopedToolIntent(clone(model), act.bale, state),
            )

        case Act.INVOKE_VOICEBOX_TURN:
            return commit(
                model,
                Buzz.invokeVoiceboxTurn(clone(model), act.bale, state),
            )

        case Act.DRAIN_VOICEBOX_SESSION:
            return commit(
                model,
                Buzz.drainVoiceboxSession(clone(model), act.bale, state),
            )

        case Act.TEARDOWN_VOICEBOX_SESSION:
            return commit(
                model,
                Buzz.teardownVoiceboxSession(clone(model), act.bale, state),
            )

        default:
            return model
    }
}
