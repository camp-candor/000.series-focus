import clone from 'clone-deep'
import * as Act from './hexmap.action.js'
import { HexmapModel } from './hexmap.model.js'
import * as Buzz from './hexmap.buzzer.js'
import type State from '../99.core/state.js'

const commit = (target: HexmapModel, next: HexmapModel): HexmapModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: HexmapModel = new HexmapModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.INIT_HEXMAP:
            return commit(model, Buzz.initHexmap(clone(model), act.bale, state))

        case Act.CREATE_ROOM:
            return commit(
                model,
                Buzz.createRoomLattice(clone(model), act.bale, state),
            )

        case Act.UPSERT_PORTAL:
            return commit(
                model,
                Buzz.upsertPortal(clone(model), act.bale, state),
            )

        case Act.PLACE_ACTOR:
            return commit(model, Buzz.placeActor(clone(model), act.bale, state))

        case Act.ADJUDICATE_MOVE_INTENT:
            return commit(
                model,
                Buzz.adjudicateMoveIntent(clone(model), act.bale, state),
            )

        case Act.READ_ROOM:
            return commit(model, Buzz.readRoom(clone(model), act.bale, state))

        case Act.EVALUATE_PATH:
            return commit(
                model,
                Buzz.evaluatePath(clone(model), act.bale, state),
            )

        case Act.EVALUATE_LOS:
            return commit(
                model,
                Buzz.evaluateLos(clone(model), act.bale, state),
            )

        case Act.EVALUATE_WITNESS_SWEEP:
            return commit(
                model,
                Buzz.evaluateWitnessSweep(clone(model), act.bale, state),
            )

        default:
            return model
    }
}
