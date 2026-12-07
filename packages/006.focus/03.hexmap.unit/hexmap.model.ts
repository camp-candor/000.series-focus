import type Hexmap from './fce/hexmap.interface.js'
import type { RoomLattice } from './fce/hexmap.interface.js'
import { DEFAULT_WORK_ENVELOPE_LIMIT } from './buz/geometry.buzz.js'

export class HexmapModel implements Hexmap {
    idx: string = 'hex00'
    rooms: Record<string, RoomLattice> = {}
    workEnvelopeLimit: number = DEFAULT_WORK_ENVELOPE_LIMIT
}
