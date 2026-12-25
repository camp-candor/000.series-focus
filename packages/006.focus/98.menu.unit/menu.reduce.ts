import clone from 'clone-deep'
import * as Act from './menu.action.js'
import { MenuModel } from './menu.model.js'
import * as Buzz from './menu.buzzer.js'
import State from '../99.core/state.js'

export function reducer(
    model: MenuModel = new MenuModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.UPDATE_MENU:
            return Buzz.updateMenu(clone(model), act.bale, state)

        case Act.INIT_MENU:
            return Buzz.initMenu(clone(model), act.bale, state)

        case Act.CAST_MENU:
            return Buzz.castMenu(clone(model), act.bale, state)

        case Act.HEXMAP_MENU:
            return Buzz.hexmapMenu(clone(model), act.bale, state)

        case Act.AIRLOCK_MENU:
            return Buzz.airlockMenu(clone(model), act.bale, state)

        case Act.CONDUCTOR_MENU:
            return Buzz.conductorMenu(clone(model), act.bale, state)

        case Act.EDGE_MENU:
            return Buzz.edgeMenu(clone(model), act.bale, state)

        case Act.SPOKE_MENU:
            return Buzz.spokeMenu(clone(model), act.bale, state)

        default:
            return model
    }
}
