import Model from './99.core/interface/model.interface.js'

import FocusUnit from './00.focus.unit/focus.unit.js'
import ModelUnit from './01.model.unit/model.unit.js'
import CastUnit from './02.cast.unit/cast.unit.js'
import HexmapUnit from './03.hexmap.unit/hexmap.unit.js'
import AirlockUnit from './04.airlock.unit/airlock.unit.js'
import VoiceboxUnit from './05.voicebox.unit/voicebox.unit.js'
import ConductorUnit from './06.conductor.unit/conductor.unit.js'
import SpokeUnit from './07.spoke.unit/spoke.unit.js'
import CollectUnit from './97.collect.unit/collect.unit.js'
import MenuUnit from './98.menu.unit/menu.unit.js'
import BusUnit from './99.bus.unit/bus.unit.js'

import Focus from './00.focus.unit/fce/focus.interface.js'
import { FocusModel } from './00.focus.unit/focus.model.js'
import ModelInterface from './01.model.unit/fce/model.interface.js'
import { ModelModel } from './01.model.unit/model.model.js'
import Cast from './02.cast.unit/fce/cast.interface.js'
import { CastModel } from './02.cast.unit/cast.model.js'
import Hexmap from './03.hexmap.unit/fce/hexmap.interface.js'
import { HexmapModel } from './03.hexmap.unit/hexmap.model.js'
import Airlock from './04.airlock.unit/fce/airlock.interface.js'
import { AirlockModel } from './04.airlock.unit/airlock.model.js'
import Voicebox from './05.voicebox.unit/fce/voicebox.interface.js'
import { VoiceboxModel } from './05.voicebox.unit/voicebox.model.js'
import Conductor from './06.conductor.unit/fce/conductor.interface.js'
import { ConductorModel } from './06.conductor.unit/conductor.model.js'
import SpokeState from './07.spoke.unit/fce/spoke.interface.js'
import { SpokeModel } from './07.spoke.unit/spoke.model.js'
import Collect from './97.collect.unit/fce/collect.interface.js'
import { CollectModel } from './97.collect.unit/collect.model.js'
import Menu from './98.menu.unit/fce/menu.interface.js'
import { MenuModel } from './98.menu.unit/menu.model.js'
import Bus from './99.bus.unit/fce/bus.interface.js'
import { BusModel } from './99.bus.unit/bus.model.js'

export const list: Array<any> = [
    FocusUnit,
    ModelUnit,
    CastUnit,
    HexmapUnit,
    AirlockUnit,
    VoiceboxUnit,
    ConductorUnit,
    SpokeUnit,
    CollectUnit,
    MenuUnit,
    BusUnit,
]

import * as reduceFromFocus from './00.focus.unit/focus.reduce.js'
import * as reduceFromModel from './01.model.unit/model.reduce.js'
import * as reduceFromCast from './02.cast.unit/cast.reduce.js'
import * as reduceFromHexmap from './03.hexmap.unit/hexmap.reduce.js'
import * as reduceFromAirlock from './04.airlock.unit/airlock.reduce.js'
import * as reduceFromVoicebox from './05.voicebox.unit/voicebox.reduce.js'
import * as reduceFromConductor from './06.conductor.unit/conductor.reduce.js'
import * as reduceFromSpoke from './07.spoke.unit/spoke.reduce.js'
import * as reduceFromCollect from './97.collect.unit/collect.reduce.js'
import * as reduceFromMenu from './98.menu.unit/menu.reduce.js'
import * as reduceFromBus from './99.bus.unit/bus.reduce.js'

export const reducer: any = {
    focus: reduceFromFocus.reducer,
    model: reduceFromModel.reducer,
    cast: reduceFromCast.reducer,
    hexmap: reduceFromHexmap.reducer,
    airlock: reduceFromAirlock.reducer,
    voicebox: reduceFromVoicebox.reducer,
    conductor: reduceFromConductor.reducer,
    spoke: reduceFromSpoke.reducer,
    collect: reduceFromCollect.reducer,
    menu: reduceFromMenu.reducer,
    bus: reduceFromBus.reducer,
}

export default class UnitData implements Model {
    focus: Focus = new FocusModel()
    model: ModelInterface = new ModelModel()
    cast: Cast = new CastModel()
    hexmap: Hexmap = new HexmapModel()
    airlock: Airlock = new AirlockModel()
    voicebox: Voicebox = new VoiceboxModel()
    conductor: Conductor = new ConductorModel()
    spoke: SpokeState = new SpokeModel()
    collect: Collect = new CollectModel()
    menu: Menu = new MenuModel()
    bus: Bus = new BusModel()
}
