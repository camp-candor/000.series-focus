import clone from 'clone-deep'
import * as Act from './airlock.action.js'
import { AirlockModel } from './airlock.model.js'
import * as Buzz from './airlock.buzzer.js'
import type State from '../99.core/state.js'

const commit = (target: AirlockModel, next: AirlockModel): AirlockModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: AirlockModel = new AirlockModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.INIT_AIRLOCK:
            return commit(
                model,
                Buzz.initAirlock(clone(model), act.bale, state),
            )

        case Act.COMPILE_ACTOR_CONTEXT:
            return commit(
                model,
                Buzz.compileActorContext(clone(model), act.bale, state),
            )

        case Act.LINT_SOMATIC_TURN:
            return commit(
                model,
                Buzz.lintSomaticTurn(clone(model), act.bale, state),
            )

        case Act.SCAN_EPISTEMIC_LEAK:
            return commit(
                model,
                Buzz.scanEpistemicLeak(clone(model), act.bale, state),
            )

        case Act.TRANSFORM_FOR_OBSERVER:
            return commit(
                model,
                Buzz.transformForObserver(clone(model), act.bale, state),
            )

        case Act.READ_VIOLATIONS:
            return commit(
                model,
                Buzz.readViolations(clone(model), act.bale, state),
            )

        case Act.CLEAR_VIOLATIONS:
            return commit(
                model,
                Buzz.clearViolations(clone(model), act.bale, state),
            )

        default:
            return model
    }
}
