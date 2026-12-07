import type Conductor from './fce/conductor.interface.js'
import type { SceneState } from './fce/conductor.interface.js'
import {
    DEFAULT_MAX_RETRIES_PER_TURN,
    DEFAULT_MAX_TURNS_PER_SCENE,
} from './buz/circuit.buzz.js'

export class ConductorModel implements Conductor {
    idx: string = 'cnd00'
    scenes: Record<string, SceneState> = {}
    defaultMaxTurnsPerScene: number = DEFAULT_MAX_TURNS_PER_SCENE
    defaultMaxRetriesPerTurn: number = DEFAULT_MAX_RETRIES_PER_TURN
}
