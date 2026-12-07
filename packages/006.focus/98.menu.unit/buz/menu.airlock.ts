/* eslint-disable */
import * as ActMnu from '../menu.action.js'
import * as ActAir from '../../04.airlock.unit/airlock.action.js'
import type { MenuModel } from '../menu.model.js'
import type MenuBit from '../fce/menu.bit.js'
import type State from '../../99.core/state.js'
import { packAxial } from '../../03.hexmap.unit/buz/geometry.buzz.js'
import {
    logConsole,
    logLines,
    openChoicePanel,
    openInputPanel,
    safeUnitHunt,
} from './menu.helper.js'

const BACK_LABEL = 'FOCUS MENU'

export const airlockMenu = async (cpy: MenuModel, bal: MenuBit, ste: State) => {
    await logConsole('--- 04.EPISTEMIC AIRLOCK SUBMENU ---')

    const lst = [
        'Preview Scrubbed Actor Context',
        'Run Somatic & Leak Lint Pass',
        'Test Dual-Channel Parenthetical Split',
        'Read Airlock Violation Log',
        'Clear Airlock Violation Log',
        BACK_LABEL,
    ]

    const src = await openChoicePanel(lst)

    switch (src) {
        case 'Preview Scrubbed Actor Context': {
            const idRes = await openInputPanel('Actor ID', 'actor_alpha')
            if (idRes.cancelled) break
            const cast = ste?.value?.cast
            const dossier = cast?.actors?.[idRes.value]
            if (!dossier) {
                await logConsole(
                    `>> [WARN] Register actor first in Cast Menu: ${idRes.value}`,
                )
                break
            }
            const res = await safeUnitHunt(ste, ActAir.COMPILE_ACTOR_CONTEXT, {
                dat: {
                    actor: dossier,
                    beliefs: cast.beliefs?.[idRes.value] || {},
                    mysteries: cast.mysteries || {},
                    voiceNotes: '',
                },
            })
            const ctx = res?.airBit?.dat?.context
            if (ctx) {
                const included =
                    ctx.includedTopics || ctx.includedTopicIds || []
                const omitted = ctx.omittedTopics || ctx.omittedTopicIds || []
                await logLines([
                    `>> [AIRLOCK] Context for ${ctx.actorId} | Included=[${included.join(',')}] | Omitted=[${omitted.join(',')}]`,
                    ...ctx.promptText
                        .split('\n')
                        .map((line: string) => `:: ${line}`),
                ])
            }
            break
        }

        case 'Run Somatic & Leak Lint Pass': {
            const idRes = await openInputPanel(
                'Speaker Actor ID',
                'actor_alpha',
            )
            if (idRes.cancelled) break
            const textRes = await openInputPanel(
                'Candidate Spoken Text',
                'Check the scratched_brass latch.',
            )
            if (textRes.cancelled) break
            const actionRes = await openInputPanel(
                'Declared Motor Actions (csv)',
                'step_back',
            )
            if (actionRes.cancelled) break

            const cast = ste?.value?.cast
            const dossier = cast?.actors?.[idRes.value]
            if (!dossier) {
                await logConsole(`>> [WARN] Actor not found: ${idRes.value}`)
                break
            }

            const turn = {
                turnId: `lint_${Date.now()}`,
                actorId: idRes.value,
                spokenText: textRes.value,
                extractedMotorActions: actionRes.value
                    .split(',')
                    .map((a) => a.trim())
                    .filter(Boolean),
                cameraParenthetical: 'hidden tension',
                interlocutorPercept: 'shifts posture',
                vocalEnergyCdB: 500,
            }

            const somRes = await safeUnitHunt(ste, ActAir.LINT_SOMATIC_TURN, {
                dat: { turn, somatic: dossier.somatic },
            })
            const leakRes = await safeUnitHunt(
                ste,
                ActAir.SCAN_EPISTEMIC_LEAK,
                {
                    dat: {
                        turn,
                        beliefs: cast.beliefs?.[idRes.value] || {},
                        mysteries: cast.mysteries || {},
                    },
                },
            )

            const allViolations = [
                ...(somRes?.airBit?.dat?.violations || []),
                ...(leakRes?.airBit?.dat?.violations || []),
            ]
            if (allViolations.length === 0) {
                await logConsole(
                    `>> [OK] Somatic + Epistemic lint PASSED for ${idRes.value}`,
                )
            } else {
                await logLines([
                    `>> [FAIL] Blocked with ${allViolations.length} violation(s):`,
                    ...allViolations.map(
                        (v: any) => `:: [${v.code}] ${v.detail}`,
                    ),
                ])
            }
            break
        }

        case 'Test Dual-Channel Parenthetical Split': {
            const obsRes = await openInputPanel(
                'Observer Actor ID',
                'actor_beta',
            )
            if (obsRes.cancelled) break
            const conePick = await openChoicePanel([
                '10000 (Forward 120-deg)',
                '2500 (Oblique Flank)',
                '0 (Blind Spot)',
            ])
            const facingConeBp = conePick.startsWith('10000')
                ? 10000
                : conePick.startsWith('2500')
                  ? 2500
                  : 0
            const relativeSector =
                facingConeBp === 10000 ? 0 : facingConeBp === 2500 ? 2 : 3

            const cast = ste?.value?.cast
            const observerDossier = cast?.actors?.[obsRes.value] || {
                actorId: obsRes.value,
                displayName: `Actor ${obsRes.value}`,
                surfaceWant: '',
                actualWant: '',
                somatic: {
                    availableArms: 2,
                    bannedKineticVerbs: [],
                    visualAcuityBp: 10000,
                    auditoryThresholdCdB: 250,
                    vocalImpairmentFlag: false,
                },
                inventory: [],
                voiceRail: {
                    registerTag: 'neutral',
                    idiolectTics: [],
                    bannedVocabulary: [],
                },
                escalationCeiling: { maxTier: 3, breakCondition: '' },
                refusalVectors: [],
            }

            const turn = {
                turnId: 'split_probe',
                actorId: 'actor_alpha',
                spokenText: 'Keep your distance.',
                extractedMotorActions: [],
                cameraParenthetical: 'PRIVATE_CAMERA_ONLY_TREMOR',
                interlocutorPercept: 'advancing, knuckles white on the ledger',
                vocalEnergyCdB: 550,
                microTells: [
                    {
                        phrase: 'knuckles white on the ledger',
                        minVisualQualityBp: 7500,
                        neutralFallback: 'holding the ledger',
                    },
                ],
            }

            const percepts = [
                {
                    roomId: 'room_alpha',
                    observerId: observerDossier.actorId,
                    sourceActorId: 'actor_alpha',
                    channel: 'OPTICAL',
                    sourceHex: packAxial(0, 0),
                    targetHex: packAxial(1, 0),
                    hexDistance: 1,
                    signalCdB: 0,
                    ambientCdB: 200,
                    relativeSector,
                    facingConeBp,
                    observerFacing: 0,
                },
                {
                    roomId: 'room_alpha',
                    observerId: observerDossier.actorId,
                    sourceActorId: 'actor_alpha',
                    channel: 'ACOUSTIC',
                    sourceHex: packAxial(0, 0),
                    targetHex: packAxial(1, 0),
                    hexDistance: 1,
                    signalCdB: 500,
                    ambientCdB: 200,
                    relativeSector,
                    facingConeBp,
                    observerFacing: 0,
                },
            ]

            const res = await safeUnitHunt(ste, ActAir.TRANSFORM_FOR_OBSERVER, {
                dat: {
                    turn,
                    percepts,
                    observerId: observerDossier.actorId,
                    observerSomatic: observerDossier.somatic,
                },
            })
            const p = res?.airBit?.dat?.percept
            if (p) {
                await logLines([
                    `>> [SPLIT] Observer=${p.observerId} | opticalSeen=${p.opticalSeen} (bp=${p.visualQualityBp}) | acousticHeard=${p.acousticHeard} (${p.acousticClarity})`,
                    `:: HeardText=${p.heardText || 'NONE'}`,
                    `:: MicroTells=${JSON.stringify(p.microTells)}`,
                    `:: CameraParentheticalStripped=${!('cameraParenthetical' in p)}`,
                ])
            }
            break
        }

        case 'Read Airlock Violation Log': {
            const res = await safeUnitHunt(ste, ActAir.READ_VIOLATIONS, {})
            const dat = res?.airBit?.dat
            const list = dat?.violations || []
            await logLines([
                `>> [VIOLATIONS] Checks=${dat?.totalChecks ?? 0} | Blocked=${dat?.totalBlocked ?? 0}`,
                ...list.map(
                    (v: any) =>
                        `:: [${v.code}] actor=${v.actorId} | ${v.detail}`,
                ),
            ])
            break
        }

        case 'Clear Airlock Violation Log': {
            await safeUnitHunt(ste, ActAir.CLEAR_VIOLATIONS, {})
            await logConsole('>> [OK] Airlock violation log cleared.')
            break
        }

        case BACK_LABEL:
        default:
            if (bal?.slv) bal.slv({ mnuBit: { idx: 'airlock-menu-back' } })
            await ste.hunt(ActMnu.UPDATE_MENU, {})
            return cpy
    }

    if (bal?.slv) bal.slv({ mnuBit: { idx: 'airlock-menu', src } })
    if ((bal as any)?.val !== 1) {
        setTimeout(() => {
            void ste.hunt(ActMnu.AIRLOCK_MENU, {})
        }, 333)
    }
    return cpy
}
