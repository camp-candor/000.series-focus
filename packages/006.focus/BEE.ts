import Model from './99.core/interface/model.interface.js'

import FocusUnit from './00.focus.unit/focus.unit.js'
import ModelUnit from './01.model.unit/model.unit.js'
import CollectUnit from './97.collect.unit/collect.unit.js'
import MenuUnit from './98.menu.unit/menu.unit.js'
import BusUnit from './99.bus.unit/bus.unit.js'

import Focus from './00.focus.unit/fce/focus.interface.js'
import { FocusModel } from './00.focus.unit/focus.model.js'
import ModelInterface from './01.model.unit/fce/model.interface.js'
import { ModelModel } from './01.model.unit/model.model.js'
import Collect from './97.collect.unit/fce/collect.interface.js'
import { CollectModel } from './97.collect.unit/collect.model.js'
import Menu from './98.menu.unit/fce/menu.interface.js'
import { MenuModel } from './98.menu.unit/menu.model.js'
import Bus from './99.bus.unit/fce/bus.interface.js'
import { BusModel } from './99.bus.unit/bus.model.js'

export const list: Array<any> = [
    FocusUnit,
    ModelUnit,
    CollectUnit,
    MenuUnit,
    BusUnit,
]

import * as reduceFromFocus from './00.focus.unit/focus.reduce.js'
import * as reduceFromModel from './01.model.unit/model.reduce.js'
import * as reduceFromCollect from './97.collect.unit/collect.reduce.js'
import * as reduceFromMenu from './98.menu.unit/menu.reduce.js'
import * as reduceFromBus from './99.bus.unit/bus.reduce.js'

export const reducer: any = {
    focus: reduceFromFocus.reducer,
    model: reduceFromModel.reducer,
    collect: reduceFromCollect.reducer,
    menu: reduceFromMenu.reducer,
    bus: reduceFromBus.reducer,
}

export default class UnitData implements Model {
    focus: Focus = new FocusModel()
    model: ModelInterface = new ModelModel()
    collect: Collect = new CollectModel()
    menu: Menu = new MenuModel()
    bus: Bus = new BusModel()
}
