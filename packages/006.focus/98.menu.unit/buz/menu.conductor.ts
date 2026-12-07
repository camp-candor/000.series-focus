/* eslint-disable */
import * as ActMnu from '../menu.action.js'
import * as ActCst from '../../02.cast.unit/cast.action.js'
import * as ActHex from '../../03.hexmap.unit/hexmap.action.js'
import * as ActAir from '../../04.airlock.unit/airlock.action.js'
import * as ActVbx from '../../05.voicebox.unit/voicebox.action.js'
import * as ActCnd from '../../06.conductor.unit/conductor.action.js'
import { EpistemicHorizonEnum } from '../../02.cast.unit/fce/belief.interface.js'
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

const seedDemoCastAndRoom = async (ste: State, roomId: string) => {
    const cast = ste?.value?.cast
    const hex = ste?.value?.hexmap

    if (!cast?.actors?.actor_holder) {
        await safeUnitHunt(ste, ActCst.INIT_CAST, { idx: 'cast-tui' })
        const base = (actorId: string, banned: string[]) => ({
            actorId,
            displayName: `Actor ${actorId}`,
            surfaceWant: 'Keep cover',
            actualWant: 'Control the vault key',
            somatic: {
                availableArms: 2,
                bannedKineticVerbs: banned,
                visualAcuityBp: 10000,
                auditoryThresholdCdB: 250,
                vocalImpairmentFlag: false,
            },
            inventory: [],
            voiceRail: {
                registerTag: 'clipped',
                idiolectTics: [],
                bannedVocabulary: [],
            },
            escalationCeiling: {
                maxTier: 3,
                breakCondition: 'Direct exposure',
            },
            refusalVectors: [],
        })
        await safeUnitHunt(ste, ActCst.REGISTER_ACTOR, {
            dat: base('actor_holder', ['sprint']),
        })
        await safeUnitHunt(ste, ActCst.REGISTER_ACTOR, {
            dat: base('actor_ignorant', ['vault']),
        })
        await safeUnitHunt(ste, ActCst.REGISTER_ACTOR, {
            dat: base('actor_eavesdropper', ['vault']),
        })
        await safeUnitHunt(ste, ActCst.REGISTER_MYSTERY, {
            dat: {
                topicId: 'topic_vault_key',
                summary: 'Key hidden in basement_safe',
                bannedAttenuationTokens: ['masterkey', 'basement_safe'],
                permittedClueTokens: ['scratched_brass'],
            },
        })
        await safeUnitHunt(ste, ActCst.UPDATE_BELIEF_RECORD, {
            dat: {
                holderId: 'actor_holder',
                topicId: 'topic_vault_key',
                proposition: 'Hid the masterkey inside basement_safe',
                horizon: EpistemicHorizonEnum.WITHHELD,
                confidenceBp: 10000,
                sourceEventId: 'evt_tui_seed',
                sourceType: 'DIRECT_PERCEPT',
                hopCount: 0,
            },
        })
        await safeUnitHunt(ste, ActCst.OVERRIDE_HORIZON, {
            dat: {
                holderId: 'actor_ignorant',
                topicId: 'topic_vault_key',
                horizon: EpistemicHorizonEnum.TOTAL_IGNORANCE,
            },
        })
    }

    if (!hex?.rooms?.[roomId]) {
        await safeUnitHunt(ste, ActHex.INIT_HEXMAP, {
            idx: 'hex-tui',
            val: 512,
        })
        await safeUnitHunt(ste, ActHex.CREATE_ROOM, {
            dat: {
                roomId,
                ambientCdB: 200,
                stepAcousticLossCdB: 60,
                cells: [
                    { q: 0, r: 0, capacity: 2 },
                    { q: 1, r: 0, capacity: 2 },
                    { q: 2, r: 0, capacity: 2 },
                ],
            },
        })
        await safeUnitHunt(ste, ActHex.UPSERT_PORTAL, {
            dat: {
                roomId,
                portalId: 'wall_damped',
                aQ: 1,
                aR: 0,
                bQ: 2,
                bR: 0,
                state: 'CLOSED',
                opticalOpaqueWhenClosed: true,
                closedAcousticDampingCdB: 250,
            },
        })
    }

    if (!ste?.value?.airlock?.idx) {
        await safeUnitHunt(ste, ActAir.INIT_AIRLOCK, { idx: 'air-tui' })
    }
    if (!ste?.value?.voicebox?.idx) {
        await safeUnitHunt(ste, ActVbx.INIT_VOICEBOX, { idx: 'vbx-tui' })
    }
}

export const conductorMenu = async (
    cpy: MenuModel,
    bal: MenuBit,
    ste: State,
) => {
    await logConsole('--- 06.SCENE CONDUCTOR SUBMENU ---')

    const lst = [
        'Start Local Scene',
        'Step One Mediated Turn',
        'Inspect Per-Actor Transcripts',
        'Trigger Circuit-Breaker Halt Test',
        'Close & Teardown Scene',
        BACK_LABEL,
    ]

    const src = await openChoicePanel(lst)

    switch (src) {
        case 'Start Local Scene': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_01')
            if (sceneRes.cancelled) break
            const roomRes = await openInputPanel('Room ID', 'room_alpha')
            if (roomRes.cancelled) break

            await seedDemoCastAndRoom(ste, roomRes.value)

            const res = await safeUnitHunt(ste, ActCnd.START_SCENE_CONDUCTOR, {
                dat: {
                    sceneId: sceneRes.value,
                    roomId: roomRes.value,
                    participants: [
                        { actorId: 'actor_holder', q: 0, r: 0, facing: 0 },
                        { actorId: 'actor_ignorant', q: 1, r: 0, facing: 3 },
                        {
                            actorId: 'actor_eavesdropper',
                            q: 2,
                            r: 0,
                            facing: 3,
                        },
                    ],
                },
            })
            if (res?.cndBit?.dat?.ok) {
                const s = res.cndBit.dat.scene
                await logConsole(
                    `>> [OK] Scene=${s.sceneId} ACTIVE | Epoch=${s.fencingEpoch} | Cast=[${s.participantIds.join(',')}]`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cndBit?.dat?.error || 'start scene failed'}`,
                )
            }
            break
        }

        case 'Step One Mediated Turn': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_01')
            if (sceneRes.cancelled) break
            const speakerRes = await openInputPanel(
                'Speaker Actor ID',
                'actor_holder',
            )
            if (speakerRes.cancelled) break
            const speechRes = await openInputPanel(
                'Spoken Line',
                'Check the scratched_brass latch near the rail.',
            )
            if (speechRes.cancelled) break
            const energyRes = await openInputPanel('Vocal Energy (cdB)', '500')
            if (energyRes.cancelled) break

            const res = await safeUnitHunt(ste, ActCnd.STEP_SCENE_TURN, {
                dat: {
                    sceneId: sceneRes.value,
                    speakerId: speakerRes.value,
                    turnGenerator: ({ turnId, speakerId }: any) => ({
                        turnId,
                        actorId: speakerId,
                        spokenText: speechRes.value,
                        extractedMotorActions: [],
                        cameraParenthetical: 'hidden pulse in throat',
                        interlocutorPercept: 'gestures calmly',
                        vocalEnergyCdB: Number(energyRes.value) || 500,
                    }),
                },
            })
            if (res?.cndBit?.dat?.ok) {
                const e = res.cndBit.dat.entry
                await logConsole(
                    `>> [TURN] Seq=${e.seq} Epoch=${e.epoch} Speaker=${e.speakerId} VisibleTo=[${e.visibleToActorIds.join(',')}]`,
                )
            } else {
                await logConsole(
                    `>> [HALT] ${res?.cndBit?.dat?.errorCode || res?.cndBit?.dat?.code || 'turn failed'}`,
                )
            }
            break
        }

        case 'Inspect Per-Actor Transcripts': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_01')
            if (sceneRes.cancelled) break
            const readRes = await safeUnitHunt(ste, ActCnd.READ_SCENE, {
                idx: sceneRes.value,
            })
            const scene = readRes?.cndBit?.dat?.scene
            if (!scene) {
                await logConsole(`>> [WARN] Scene not found: ${sceneRes.value}`)
                break
            }

            await logConsole(
                `>> [TRANSCRIPTS] Scene=${scene.sceneId} Lifecycle=${scene.lifecycle} Epoch=${scene.fencingEpoch}`,
            )
            for (const actorId of scene.participantIds) {
                const tRes = await safeUnitHunt(
                    ste,
                    ActCnd.GET_ACTOR_TRANSCRIPT,
                    {
                        dat: { sceneId: scene.sceneId, actorId },
                    },
                )
                const entries = tRes?.cndBit?.dat?.entries || []
                await logConsole(
                    `:: Actor=${actorId} | ObservedEntries=${entries.length}`,
                )
                for (const item of entries) {
                    await logConsole(
                        `   -> From=${item.sourceActorId} | See=${item.canSee} | Hear=${item.canHear}(${item.acousticClarity}) | Speech=${item.spokenText ?? 'NONE'}`,
                    )
                }
            }
            break
        }

        case 'Trigger Circuit-Breaker Halt Test': {
            const sceneRes = await openInputPanel('Scene ID', 'scene_01')
            if (sceneRes.cancelled) break
            const res = await safeUnitHunt(ste, ActCnd.STEP_SCENE_TURN, {
                dat: {
                    sceneId: sceneRes.value,
                    speakerId: 'actor_holder',
                    turnGenerator: ({ turnId }: any) => ({
                        turnId,
                        actorId: 'actor_holder',
                        spokenText:
                            'The masterkey is inside the basement_safe!',
                        extractedMotorActions: [],
                        cameraParenthetical: '',
                        interlocutorPercept: 'blurts out secret',
                        vocalEnergyCdB: 600,
                    }),
                },
            })
            if (res?.cndBit?.dat?.halted) {
                await logConsole(
                    `>> [OK] Circuit Breaker Tripped: ${res.cndBit.dat.errorCode} (failures=${res.cndBit.dat.divergence?.consecutiveFailures})`,
                )
            } else {
                await logConsole(
                    `>> [WARN] Breaker response: ${res?.cndBit?.dat?.errorCode || 'unexpected'}`,
                )
            }
            break
        }

        case 'Close & Teardown Scene': {
            const sceneRes = await openInputPanel(
                'Scene ID to teardown',
                'scene_01',
            )
            if (sceneRes.cancelled) break
            const confirm = await openChoicePanel([
                'NO - KEEP SCENE ACTIVE',
                'YES - DRAIN AND TEARDOWN SCENE',
            ])
            if (confirm !== 'YES - DRAIN AND TEARDOWN SCENE') {
                await logConsole(':: [CANCEL] Scene teardown aborted.')
                break
            }

            const res = await safeUnitHunt(ste, ActCnd.CLOSE_SCENE_CONDUCTOR, {
                idx: sceneRes.value,
            })
            if (res?.cndBit?.dat?.ok) {
                await logConsole(
                    `>> [OK] Scene=${sceneRes.value} CLOSED | ClosingH_root=${res.cndBit.dat.closingSnapshotHash || 'NONE'}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cndBit?.dat?.error || 'teardown failed'}`,
                )
            }
            break
        }

        case BACK_LABEL:
        default:
            if (bal?.slv) bal.slv({ mnuBit: { idx: 'conductor-menu-back' } })
            await ste.hunt(ActMnu.UPDATE_MENU, {})
            return cpy
    }

    if (bal?.slv) bal.slv({ mnuBit: { idx: 'conductor-menu', src } })
    if ((bal as any)?.val !== 1) {
        setTimeout(() => {
            void ste.hunt(ActMnu.CONDUCTOR_MENU, {})
        }, 333)
    }
    return cpy
}
