import { FocusModel } from '../focus.model.js'
import FocusBit from '../fce/focus.bit.js'
import State from '../../99.core/state.js'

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
