import clone from 'clone-deep'
import * as Act from './cast.action.js'
import { CastModel } from './cast.model.js'
import * as Buzz from './cast.buzzer.js'
import type State from '../99.core/state.js'

const commit = (target: CastModel, next: CastModel): CastModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: CastModel = new CastModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.INIT_CAST:
            return commit(model, Buzz.initCast(clone(model), act.bale, state))

        case Act.REGISTER_ACTOR:
            return commit(
                model,
                Buzz.registerActor(clone(model), act.bale, state),
            )

        case Act.READ_ACTOR:
            return commit(model, Buzz.readActor(clone(model), act.bale, state))

        case Act.UPDATE_SOMATIC_MASK:
            return commit(
                model,
                Buzz.updateSomaticMask(clone(model), act.bale, state),
            )

        case Act.REGISTER_MYSTERY:
            return commit(
                model,
                Buzz.registerMystery(clone(model), act.bale, state),
            )

        case Act.LIST_ACTORS:
            return commit(model, Buzz.listActors(clone(model), act.bale, state))

        case Act.SEAL_CAST_SNAPSHOT:
            return commit(
                model,
                Buzz.sealCastSnapshot(clone(model), act.bale, state),
            )

        case Act.PURGE_CAST:
            return commit(model, Buzz.purgeCast(clone(model), act.bale, state))

        case Act.UPDATE_BELIEF_RECORD:
            return commit(
                model,
                Buzz.updateBeliefRecord(clone(model), act.bale, state),
            )

        case Act.OVERRIDE_HORIZON:
            return commit(
                model,
                Buzz.overrideHorizon(clone(model), act.bale, state),
            )

        default:
            return model
    }
}
