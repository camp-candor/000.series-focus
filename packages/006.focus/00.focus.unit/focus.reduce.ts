import clone from 'clone-deep'
import * as Act from './focus.action.js'
import { FocusModel } from './focus.model.js'
import * as Buzz from './focus.buzzer.js'
import State from '../99.core/state.js'

const commit = (target: FocusModel, next: FocusModel): FocusModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: FocusModel = new FocusModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.UPDATE_FOCUS:
            return commit(
                model,
                Buzz.updateFocus(clone(model), act.bale, state),
            )

        case Act.INIT_FOCUS:
            return commit(model, Buzz.initFocus(clone(model), act.bale, state))

        case Act.TEST_FOCUS:
            return commit(model, Buzz.testFocus(clone(model), act.bale, state))

        case Act.LIST_FOCUS:
            return Buzz.listFocus(clone(model), act.bale, state)

        case Act.SYNC_FOCUS_HEX:
            return commit(
                model,
                Buzz.syncFocusHex(clone(model), act.bale, state),
            )

        default:
            return model
    }
}
