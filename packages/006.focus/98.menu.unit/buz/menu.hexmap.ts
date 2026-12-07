/* eslint-disable */
import * as ActMnu from '../menu.action.js'
import * as ActHex from '../../03.hexmap.unit/hexmap.action.js'
import type { MenuModel } from '../menu.model.js'
import type MenuBit from '../fce/menu.bit.js'
import type State from '../../99.core/state.js'
import {
    logConsole,
    logLines,
    openChoicePanel,
    openInputPanel,
    safeUnitHunt,
} from './menu.helper.js'

const BACK_LABEL = 'FOCUS MENU'

export const hexmapMenu = async (cpy: MenuModel, bal: MenuBit, ste: State) => {
    await logConsole('--- 03.HEXMAP STAGE SUBMENU ---')

    const lst = [
        'Create Room Lattice',
        'Place Actor On Hex',
        'Adjudicate Move Intent',
        'Toggle Portal Occluder',
        'Probe Optical LoS',
        'Run Acoustic Witness Sweep',
        'Inspect Room State',
        BACK_LABEL,
    ]

    const src = await openChoicePanel(lst)

    switch (src) {
        case 'Create Room Lattice': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const radRes = await openInputPanel('Hex Radius (0-6)', '2')
            if (radRes.cancelled) break
            const ambRes = await openInputPanel(
                'Ambient Noise Floor (cdB)',
                '200',
            )
            if (ambRes.cancelled) break

            const res = await safeUnitHunt(ste, ActHex.CREATE_ROOM, {
                dat: {
                    roomId: roomRes.value,
                    radius: Number(radRes.value) || 2,
                    ambientCdB: Number(ambRes.value) || 200,
                },
            })
            if (res?.hexBit?.dat?.ok) {
                await logConsole(
                    `>> [OK] Room=${roomRes.value} | Cells=${res.hexBit.dat.cellCount}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.hexBit?.dat?.error || 'create room failed'}`,
                )
            }
            break
        }

        case 'Place Actor On Hex': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const actorRes = await openInputPanel('Actor ID', 'actor_alpha')
            if (actorRes.cancelled) break
            const qRes = await openInputPanel('Axial q', '0')
            if (qRes.cancelled) break
            const rRes = await openInputPanel('Axial r', '0')
            if (rRes.cancelled) break
            const faceRes = await openInputPanel('Facing Sector (0-5)', '0')
            if (faceRes.cancelled) break

            const res = await safeUnitHunt(ste, ActHex.PLACE_ACTOR, {
                dat: {
                    roomId: roomRes.value,
                    actorId: actorRes.value,
                    q: Number(qRes.value) || 0,
                    r: Number(rRes.value) || 0,
                    facing: Number(faceRes.value) || 0,
                },
            })
            if (res?.hexBit?.dat?.ok) {
                const p = res.hexBit.dat.placement
                await logConsole(
                    `>> [OK] Placed ${p.actorId} in ${p.roomId} at (${p.q},${p.r}) facing=${p.facing}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.hexBit?.dat?.error || 'place actor failed'}`,
                )
            }
            break
        }

        case 'Adjudicate Move Intent': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const actorRes = await openInputPanel('Actor ID', 'actor_alpha')
            if (actorRes.cancelled) break
            const qRes = await openInputPanel('Target q', '1')
            if (qRes.cancelled) break
            const rRes = await openInputPanel('Target r', '0')
            if (rRes.cancelled) break

            const res = await safeUnitHunt(ste, ActHex.ADJUDICATE_MOVE_INTENT, {
                dat: {
                    roomId: roomRes.value,
                    actorId: actorRes.value,
                    targetQ: Number(qRes.value) || 0,
                    targetR: Number(rRes.value) || 0,
                },
            })
            if (res?.hexBit?.dat?.ok) {
                const p = res.hexBit.dat.placement
                const disp = res.hexBit.dat.displaced
                await logConsole(
                    `>> [OK] Moved ${p.actorId} -> (${p.q},${p.r}) | cost=${res.hexBit.dat.costUnits} | displaced=${disp ? disp.actorId : 'NONE'}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] Move rejected: ${res?.hexBit?.dat?.reason || 'UNKNOWN'}`,
                )
            }
            break
        }

        case 'Toggle Portal Occluder': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const portalRes = await openInputPanel('Portal ID', 'wall_damped')
            if (portalRes.cancelled) break
            const aRes = await openInputPanel('Cell A (q,r)', '1,0')
            if (aRes.cancelled) break
            const bRes = await openInputPanel('Cell B (q,r)', '2,0')
            if (bRes.cancelled) break
            const statePick = await openChoicePanel([
                'OPEN',
                'CLOSED',
                'LOCKED',
                'CANCEL',
            ])
            if (!statePick || statePick === 'CANCEL') break
            const dampRes = await openInputPanel(
                'Closed Acoustic Damping (cdB)',
                '250',
            )
            if (dampRes.cancelled) break

            const [aQ, aR] = aRes.value
                .split(',')
                .map((n) => Number(n.trim()) || 0)
            const [bQ, bR] = bRes.value
                .split(',')
                .map((n) => Number(n.trim()) || 0)

            const res = await safeUnitHunt(ste, ActHex.UPSERT_PORTAL, {
                dat: {
                    roomId: roomRes.value,
                    portalId: portalRes.value,
                    aQ,
                    aR,
                    bQ,
                    bR,
                    state: statePick,
                    opticalOpaqueWhenClosed: true,
                    closedAcousticDampingCdB: Number(dampRes.value) || 250,
                },
            })
            if (res?.hexBit?.dat?.ok) {
                await logConsole(
                    `>> [OK] Portal=${portalRes.value} state=${statePick} damp=${dampRes.value}cdB`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.hexBit?.dat?.error || 'portal update failed'}`,
                )
            }
            break
        }

        case 'Probe Optical LoS': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const aRes = await openInputPanel('Origin Cell (q,r)', '0,0')
            if (aRes.cancelled) break
            const bRes = await openInputPanel('Target Cell (q,r)', '2,0')
            if (bRes.cancelled) break
            const [aQ, aR] = aRes.value
                .split(',')
                .map((n) => Number(n.trim()) || 0)
            const [bQ, bR] = bRes.value
                .split(',')
                .map((n) => Number(n.trim()) || 0)

            const res = await safeUnitHunt(ste, ActHex.EVALUATE_LOS, {
                dat: { roomId: roomRes.value, aQ, aR, bQ, bR },
            })
            if (res?.hexBit?.dat?.ok) {
                await logConsole(
                    `>> [LOS] (${aQ},${aR})->(${bQ},${bR}) clear=${res.hexBit.dat.clear} blockedBy=${res.hexBit.dat.blockedBy || 'NONE'}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.hexBit?.dat?.error || 'LoS probe failed'}`,
                )
            }
            break
        }

        case 'Run Acoustic Witness Sweep': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const actorRes = await openInputPanel(
                'Source Actor ID',
                'actor_alpha',
            )
            if (actorRes.cancelled) break
            const energyRes = await openInputPanel('Vocal Energy (cdB)', '600')
            if (energyRes.cancelled) break

            const res = await safeUnitHunt(ste, ActHex.EVALUATE_WITNESS_SWEEP, {
                dat: {
                    roomId: roomRes.value,
                    sourceActorId: actorRes.value,
                    vocalEnergyCdB: Number(energyRes.value) || 600,
                },
            })
            const percepts = res?.hexBit?.dat?.percepts || []
            await logLines([
                `>> [SWEEP] Room=${roomRes.value} Source=${actorRes.value} Percepts=${percepts.length}`,
                ...percepts.map(
                    (p: any) =>
                        `:: Observer=${p.observerId} | Channel=${p.channel} | Dist=${p.hexDistance} | SignalCdB=${p.signalCdB} | ConeBp=${p.facingConeBp}`,
                ),
            ])
            break
        }

        case 'Inspect Room State': {
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break
            const res = await safeUnitHunt(ste, ActHex.READ_ROOM, {
                idx: roomRes.value,
            })
            const room = res?.hexBit?.dat?.room
            if (!room) {
                await logConsole(`>> [WARN] Room not found: ${roomRes.value}`)
            } else {
                const actorList = Object.values(room.actors || {}) as any[]
                const portalList = Object.values(room.portals || {}) as any[]
                await logLines([
                    `>> [ROOM] ${room.roomId} | Cells=${Object.keys(room.cells).length} | Ambient=${room.ambientCdB}cdB | Portals=${portalList.length}`,
                    ...actorList.map(
                        (a) =>
                            `:: Actor=${a.actorId} at (${a.q},${a.r}) facing=${a.facing}`,
                    ),
                ])
            }
            break
        }

        case BACK_LABEL:
        default:
            if (bal?.slv) bal.slv({ mnuBit: { idx: 'hexmap-menu-back' } })
            await ste.hunt(ActMnu.UPDATE_MENU, {})
            return cpy
    }

    if (bal?.slv) bal.slv({ mnuBit: { idx: 'hexmap-menu', src } })
    if ((bal as any)?.val !== 1) {
        setTimeout(() => {
            void ste.hunt(ActMnu.HEXMAP_MENU, {})
        }, 333)
    }
    return cpy
}
