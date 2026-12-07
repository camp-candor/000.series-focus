/* eslint-disable */
import * as ActMnu from '../menu.action.js'
import * as ActCst from '../../02.cast.unit/cast.action.js'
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

export const castMenu = async (cpy: MenuModel, bal: MenuBit, ste: State) => {
    await logConsole('--- 02.CAST DOSSIER SUBMENU ---')

    const lst = [
        'Register Actor Dossier',
        'Register Mystery Contract',
        'Inspect Somatic Mask',
        'Update Somatic Arms',
        'Override Epistemic Horizon',
        'Seal Cast Snapshot H_root',
        'Dump Cast Status Table',
        'Purge Cast Registry',
        BACK_LABEL,
    ]

    const src = await openChoicePanel(lst)

    switch (src) {
        case 'Register Actor Dossier': {
            const idRes = await openInputPanel('Actor ID', 'actor_alpha')
            if (idRes.cancelled) break
            const armsRes = await openInputPanel('Available Arms (0-2)', '2')
            if (armsRes.cancelled) break
            const verbRes = await openInputPanel(
                'Banned Kinetic Verbs (csv)',
                'sprint,vault',
            )
            if (verbRes.cancelled) break

            const bannedKineticVerbs = verbRes.value
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean)

            const res = await safeUnitHunt(ste, ActCst.REGISTER_ACTOR, {
                dat: {
                    actorId: idRes.value,
                    displayName: `Actor ${idRes.value}`,
                    surfaceWant: 'Maintain composure',
                    actualWant: 'Protect hidden objective',
                    somatic: {
                        availableArms: Number(armsRes.value) || 2,
                        bannedKineticVerbs,
                        visualAcuityBp: 10000,
                        auditoryThresholdCdB: 250,
                        vocalImpairmentFlag: false,
                    },
                    inventory: [],
                    voiceRail: {
                        registerTag: 'clipped_declarative',
                        idiolectTics: ['short clauses'],
                        bannedVocabulary: [],
                    },
                    escalationCeiling: {
                        maxTier: 3,
                        breakCondition: 'Direct confrontation',
                    },
                    refusalVectors: [],
                },
            })
            if (res?.cstBit?.dat?.ok) {
                await logConsole(`>> [OK] Registered actor=${idRes.value}`)
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cstBit?.dat?.error || 'register failed'}`,
                )
            }
            break
        }

        case 'Register Mystery Contract': {
            const topicRes = await openInputPanel(
                'Mystery Topic ID',
                'topic_vault_key',
            )
            if (topicRes.cancelled) break
            const bannedRes = await openInputPanel(
                'Banned Attenuation Tokens (csv)',
                'masterkey,basement_safe',
            )
            if (bannedRes.cancelled) break
            const clueRes = await openInputPanel(
                'Permitted Clue Tokens (csv)',
                'scratched_brass,oil_smudge',
            )
            if (clueRes.cancelled) break

            const res = await safeUnitHunt(ste, ActCst.REGISTER_MYSTERY, {
                dat: {
                    topicId: topicRes.value,
                    summary: `Mystery contract for ${topicRes.value}`,
                    bannedAttenuationTokens: bannedRes.value
                        .split(',')
                        .map((t) => t.trim())
                        .filter(Boolean),
                    permittedClueTokens: clueRes.value
                        .split(',')
                        .map((t) => t.trim())
                        .filter(Boolean),
                },
            })
            if (res?.cstBit?.dat?.ok) {
                await logConsole(`>> [OK] Registered mystery=${topicRes.value}`)
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cstBit?.dat?.error || 'mystery rejected'}`,
                )
            }
            break
        }

        case 'Inspect Somatic Mask': {
            const idRes = await openInputPanel(
                'Actor ID to inspect',
                'actor_alpha',
            )
            if (idRes.cancelled) break
            const res = await safeUnitHunt(ste, ActCst.READ_ACTOR, {
                idx: idRes.value,
            })
            const actor = res?.cstBit?.dat?.actor
            if (!actor) {
                await logConsole(`>> [WARN] Actor not found: ${idRes.value}`)
            } else {
                const s = actor.somatic
                await logLines([
                    `>> [SOMATIC] Actor=${actor.actorId} | Arms=${s.availableArms} | VisualBp=${s.visualAcuityBp}`,
                    `:: HearingCdB=${s.auditoryThresholdCdB} | VocalImpaired=${s.vocalImpairmentFlag}`,
                    `:: BannedVerbs=[${s.bannedKineticVerbs.join(',')}]`,
                ])
            }
            break
        }

        case 'Update Somatic Arms': {
            const idRes = await openInputPanel('Actor ID', 'actor_alpha')
            if (idRes.cancelled) break
            const armsRes = await openInputPanel(
                'New Available Arms (0-2)',
                '1',
            )
            if (armsRes.cancelled) break
            const res = await safeUnitHunt(ste, ActCst.UPDATE_SOMATIC_MASK, {
                idx: idRes.value,
                dat: { availableArms: Number(armsRes.value) },
            })
            if (res?.cstBit?.dat?.ok) {
                await logConsole(
                    `>> [OK] Updated arms for ${idRes.value} -> ${armsRes.value}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cstBit?.dat?.error || 'update failed'}`,
                )
            }
            break
        }

        case 'Override Epistemic Horizon': {
            const idRes = await openInputPanel('Holder Actor ID', 'actor_alpha')
            if (idRes.cancelled) break
            const topicRes = await openInputPanel('Topic ID', 'topic_vault_key')
            if (topicRes.cancelled) break
            const horizonPick = await openChoicePanel([
                EpistemicHorizonEnum.TOTAL_IGNORANCE,
                EpistemicHorizonEnum.RUMOR_ONLY,
                EpistemicHorizonEnum.FALSE_BELIEF,
                EpistemicHorizonEnum.PARTIAL_FACT,
                EpistemicHorizonEnum.WITHHELD,
                EpistemicHorizonEnum.FACTUAL_WITNESS,
                'CANCEL',
            ])
            if (!horizonPick || horizonPick === 'CANCEL') break

            const propRes =
                horizonPick === EpistemicHorizonEnum.TOTAL_IGNORANCE
                    ? { cancelled: false, value: '' }
                    : await openInputPanel(
                          'Belief Proposition',
                          'Observed clue near east rail',
                      )
            if (propRes.cancelled) break

            const res = await safeUnitHunt(ste, ActCst.OVERRIDE_HORIZON, {
                dat: {
                    holderId: idRes.value,
                    topicId: topicRes.value,
                    horizon: horizonPick,
                    proposition: propRes.value,
                },
            })
            if (res?.cstBit?.dat?.ok) {
                await logConsole(
                    `>> [OK] Horizon ${idRes.value}/${topicRes.value} -> ${horizonPick}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cstBit?.dat?.error || 'override failed'}`,
                )
            }
            break
        }

        case 'Seal Cast Snapshot H_root': {
            const res = await safeUnitHunt(ste, ActCst.SEAL_CAST_SNAPSHOT, {})
            if (res?.cstBit?.dat?.ok) {
                await logConsole(
                    `>> [OK] H_root=${res.cstBit.dat.stateSnapshotHash} | v=${res.cstBit.dat.snapshotVersion} | actors=${res.cstBit.dat.actorCount}`,
                )
            } else {
                await logConsole(
                    `>> [FAIL] ${res?.cstBit?.dat?.error || 'seal failed'}`,
                )
            }
            break
        }

        case 'Dump Cast Status Table': {
            const res = await safeUnitHunt(ste, ActCst.LIST_ACTORS, {})
            const actors = res?.cstBit?.dat?.actors || []
            const castSlice = ste?.value?.cast
            await logLines([
                '>> +------------------+------+----------+-----------+',
                '>> | ACTOR_ID         | ARMS | VISUALBP | HEAR_CDB  |',
                '>> +------------------+------+----------+-----------+',
                ...actors.map(
                    (a: any) =>
                        `>> | ${String(a.actorId).padEnd(16).slice(0, 16)} | ${String(a.somatic.availableArms).padEnd(4)} | ${String(a.somatic.visualAcuityBp).padEnd(8)} | ${String(a.somatic.auditoryThresholdCdB).padEnd(9)} |`,
                ),
                '>> +------------------+------+----------+-----------+',
                `:: H_root=${castSlice?.stateSnapshotHash || 'UNSEALED'} | Actors=${actors.length}`,
            ])
            break
        }

        case 'Purge Cast Registry': {
            const confirm = await openChoicePanel([
                'NO - CANCEL PURGE',
                'YES - PURGE CAST',
            ])
            if (confirm === 'YES - PURGE CAST') {
                await safeUnitHunt(ste, ActCst.PURGE_CAST, {})
                await logConsole('>> [OK] Cast registry purged.')
            } else {
                await logConsole(':: [CANCEL] Cast purge aborted.')
            }
            break
        }

        case BACK_LABEL:
        default:
            if (bal?.slv) bal.slv({ mnuBit: { idx: 'cast-menu-back' } })
            await ste.hunt(ActMnu.UPDATE_MENU, {})
            return cpy
    }

    if (bal?.slv) bal.slv({ mnuBit: { idx: 'cast-menu', src } })
    if ((bal as any)?.val !== 1) {
        setTimeout(() => {
            void ste.hunt(ActMnu.CAST_MENU, {})
        }, 333)
    }
    return cpy
}
