import FocusBit from './focus.bit.js'

export interface FocusHexPointer {
    actorId: string
    roomId: string
    q: number
    r: number
    packedCell: number
    facing: number
}

export default interface Focus {
    // idx:string;
    // focusBitList: FocusBit[];
    // focusBits: any;
    hexPointers?: Record<string, FocusHexPointer>
}
