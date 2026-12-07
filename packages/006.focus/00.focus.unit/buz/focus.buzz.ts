import { FocusModel } from '../focus.model.js'
import FocusBit from '../fce/focus.bit.js'
import State from '../../99.core/state.js'
import { packAxial } from '../../03.hexmap.unit/buz/geometry.buzz.js'

const focus = {
    list: async () => {
        return { models: [] as any[] }
    },
}

export const initFocus = (cpy: FocusModel, bal: FocusBit, ste: State) => {
    const url =
        process.env.FOCUS_URL ||
        'https://zero00-focus.onrender.com/api/focus/test'
    if (url) {
        fetch(url)
            .then((response) => response.json())
            .then((data) => {
                if (bal.slv != null) {
                    bal.slv({
                        intBit: {
                            idx: 'init-focus',
                            dat: {
                                focus: data,
                            },
                        },
                    })
                }
            })
            .catch((error: any) => {
                if (bal.slv != null) {
                    bal.slv({
                        intBit: { idx: 'init-focus-err', dat: error.message },
                    })
                }
            })
    } else {
        if (bal.slv != null) {
            bal.slv({ intBit: { idx: 'init-focus' } })
        }
    }
    return cpy
}

export const updateFocus = (cpy: FocusModel, bal: FocusBit, ste: State) => {
    bal.slv({ intBit: { idx: 'update-focus' } })

    return cpy
}

export const testFocus = (cpy: FocusModel, bal: FocusBit, ste: State) => {
    bal.slv({ mytBit: { idx: 'test-focus', val: 1 } })
    return cpy
}

export const listFocus = async (cpy: FocusModel, bal: FocusBit, ste: State) => {
    const response = await focus.list()
    if (bal.slv != null)
        bal.slv({
            olmBit: {
                idx: 'list-focus',
                lst: response.models.map((m: any) => m.name),
            },
        })
    return cpy
}

export const syncFocusHex = (cpy: FocusModel, bal: FocusBit, _ste?: State) => {
    const dat = bal?.dat || {}
    const actorId: string = dat.actorId || bal?.idx || ''
    const roomId: string = dat.roomId || ''
    if (!actorId || !roomId) {
        if (bal?.slv != null) {
            bal.slv({
                focBit: {
                    idx: 'sync-focus-hex-err',
                    dat: { ok: false, error: 'MISSING_ACTOR_OR_ROOM' },
                },
            })
        }
        return cpy
    }
    const q = Math.trunc(dat.q ?? 0)
    const r = Math.trunc(dat.r ?? 0)
    const facing = ((Math.trunc(dat.facing ?? 0) % 6) + 6) % 6
    const pointer = {
        actorId,
        roomId,
        q,
        r,
        packedCell: packAxial(q, r),
        facing,
    }
    if (!cpy.hexPointers) cpy.hexPointers = {}
    cpy.hexPointers[actorId] = pointer
    if (bal?.slv != null) {
        bal.slv({
            focBit: { idx: 'sync-focus-hex', dat: { ok: true, pointer } },
        })
    }
    return cpy
}
