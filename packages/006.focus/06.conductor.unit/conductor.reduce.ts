import clone from 'clone-deep'
import * as Act from './conductor.action.js'
import { ConductorModel } from './conductor.model.js'
import * as Buzz from './conductor.buzzer.js'
import type State from '../99.core/state.js'

const commitSync = (
    target: ConductorModel,
    next: ConductorModel,
): ConductorModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: ConductorModel = new ConductorModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.INIT_CONDUCTOR:
            return commitSync(
                model,
                Buzz.initConductor(clone(model), act.bale, state),
            )

        case Act.START_SCENE_CONDUCTOR:
            void Buzz.startSceneConductor(model, act.bale, state)
            return model

        case Act.STEP_SCENE_TURN:
            void Buzz.stepSceneTurn(model, act.bale, state)
            return model

        case Act.CLOSE_SCENE_CONDUCTOR:
            void Buzz.closeSceneConductor(model, act.bale, state)
            return model

        case Act.READ_SCENE:
            return commitSync(
                model,
                Buzz.readScene(clone(model), act.bale, state),
            )

        case Act.GET_ACTOR_TRANSCRIPT:
            return commitSync(
                model,
                Buzz.getActorTranscript(clone(model), act.bale, state),
            )

        case Act.VERIFY_CALL_STACK:
            return commitSync(
                model,
                Buzz.verifyCallStack(clone(model), act.bale, state),
            )

        case Act.PREPARE_SHARED_INTENT:
            return commitSync(
                model,
                Buzz.prepareSharedIntent(clone(model), act.bale, state),
            )

        case Act.COMMIT_SHARED_INTENT:
            return commitSync(
                model,
                Buzz.commitSharedIntent(clone(model), act.bale, state),
            )

        case Act.ABORT_SHARED_INTENT:
            return commitSync(
                model,
                Buzz.abortSharedIntent(clone(model), act.bale, state),
            )

        default:
            return model
    }
}
