/* eslint-disable */
import * as ActMnu from '../menu.action.js'
//import * as ActAgt from '../../00.agent.unit/agent.action.js';
import * as ActOlm from '../../00.focus.unit/focus.action.js'

import type { MenuModel } from '../menu.model.js'
import type MenuBit from '../fce/menu.bit.js'
import type State from '../../99.core/state.js'

import * as Grid from '../../val/grid.js'
import * as Align from '../../val/align.js'
import * as Color from '../../val/console-color.js'

import * as SHAPE from '../../val/shape.js'
import * as FOCUS from '../../val/focus.js'

let bit, lst, dex, idx, dat, src, val
let rootSlv

let SOWER, AGENT, CLICKUP

const UPDATE_GRID = '[Grid action] Update Grid'
const WRITE_CONSOLE = '[Write action] Write Console'
const UPDATE_CONSOLE = '[Console action] Update Console'
const OPEN_CHOICE = '[Open action] Open Choice'
const CLOSE_TERMINAL = '[Close action] Close Terminal'
const PRINT_MENU = '[Render action] Print Menu'

export const initMenu = async (cpy: MenuModel, bal: MenuBit, ste: State) => {
    if (bal.slv != null) rootSlv = bal.slv

    bit = await global.LIBRARY.hunt(UPDATE_GRID, {
        x: 4,
        y: 0,
        xSpan: 8,
        ySpan: 12,
    })
    bit = await global.LIBRARY.hunt(WRITE_CONSOLE, {
        idx: 'cns00',
        src: '',
        dat: { net: bit.grdBit.dat, src: 'alligaor0' },
    })

    bit = await global.LIBRARY.hunt(UPDATE_CONSOLE, {
        idx: 'cns00',
        src: '-----------',
    })
    bit = await global.LIBRARY.hunt(UPDATE_CONSOLE, {
        idx: 'cns00',
        src: 'FOCUS MENU',
    })

    bit = await global.LIBRARY.hunt(UPDATE_CONSOLE, {
        idx: 'cns00',
        src: '-----------',
    })

    await updateMenu(cpy, bal, ste)

    return cpy
}

export const updateMenu = async (cpy: MenuModel, bal: MenuBit, ste: State) => {
    lst = [
        ActOlm.UPDATE_FOCUS.split(']')[1],
        ActOlm.TEST_FOCUS.split(']')[1],
        ActOlm.LIST_FOCUS.split(']')[1],
        'Cast Dossier Menu',
        'Hexmap Stage Menu',
        'Epistemic Airlock Menu',
        'Scene Conductor Menu',
        'Edge Switchboard Menu',
        'SPOKE 3 BRIDGE MENU',
        'ROOT MENU',
    ]

    bit = await global.LIBRARY.hunt(UPDATE_GRID, {
        x: 0,
        y: 4,
        xSpan: 4,
        ySpan: 8,
    })
    bit = await global.LIBRARY.hunt(OPEN_CHOICE, {
        dat: { clr0: Color.BLACK, clr1: Color.YELLOW },
        src: Align.VERTICAL,
        lst,
        net: bit.grdBit.dat,
    })

    src = bit.chcBit.src

    switch (src) {
        case ActOlm.UPDATE_FOCUS.split(']')[1]:
            bit = await ste.hunt(ActOlm.UPDATE_FOCUS, {
                content: 'Focus Menu Selected',
            })
            bit = await global.LIBRARY.hunt(PRINT_MENU, bit)
            break

        case ActOlm.TEST_FOCUS.split(']')[1]:
            bit = await ste.hunt(ActOlm.TEST_FOCUS, {
                content: 'Focus Menu Selected',
            })
            bit = await global.LIBRARY.hunt(PRINT_MENU, bit)
            break

        case ActOlm.LIST_FOCUS.split(']')[1]:
            bit = await ste.hunt(ActOlm.LIST_FOCUS, {})
            lst = bit.olmBit.lst

            if (lst.length === 0) {
                bit = await global.LIBRARY.hunt(UPDATE_CONSOLE, {
                    idx: 'cns00',
                    src: 'No Focus Models Found',
                })
            } else {
                bit = await global.LIBRARY.hunt(UPDATE_CONSOLE, {
                    idx: 'cns00',
                    src: 'Listing Focus Models...',
                })
                lst.forEach((a: string) =>
                    global.LIBRARY.hunt(UPDATE_CONSOLE, {
                        idx: 'cns00',
                        src: a,
                    }),
                )
            }

            await new Promise((resolve) => setTimeout(resolve, 3000))
            break

        case 'ROOT MENU':
            if (rootSlv != null) rootSlv({ mnuBit: { idx: 'root-menu' } })
            return cpy

        case 'Cast Dossier Menu':
            bit = await ste.hunt(ActMnu.CAST_MENU, {})
            return cpy

        case 'Hexmap Stage Menu':
            bit = await ste.hunt(ActMnu.HEXMAP_MENU, {})
            return cpy

        case 'Epistemic Airlock Menu':
            bit = await ste.hunt(ActMnu.AIRLOCK_MENU, {})
            return cpy

        case 'Scene Conductor Menu':
            bit = await ste.hunt(ActMnu.CONDUCTOR_MENU, {})
            return cpy

        case 'Edge Switchboard Menu':
            bit = await ste.hunt(ActMnu.EDGE_MENU, {})
            return cpy

        case 'SPOKE 3 BRIDGE MENU':
            bit = await ste.hunt(ActMnu.SPOKE_MENU, {})
            return cpy

        default:
            // Terminal teardown lives on the LIBRARY state; route the close
            // through global.LIBRARY so the Blessed screen actually tears down
            // instead of dispatching into this package (no terminal reducer).
            bit = await global.LIBRARY.hunt(CLOSE_TERMINAL, {})
            break
    }

    setTimeout(async () => {
        bit = await ste.hunt(ActMnu.UPDATE_MENU, {})
    }, 333)

    return cpy
}

const patch = (ste, type, bale) => ste.dispatch({ type, bale })
