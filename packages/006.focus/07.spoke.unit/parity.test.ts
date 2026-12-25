import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import sim, {
    ActCst,
    ActSpk,
    EpistemicHorizonEnum,
    SPOKE3_WIRE_VERSION,
    computeEpistemicSettlementDigest,
} from '../hunt.js'
import {
    formatSpoke3CertificationLines,
    runSpoke3CertificationSummary,
    spokeMenu,
} from '../98.menu.unit/buz/menu.spoke.js'
import { MenuModel } from '../98.menu.unit/menu.model.js'

const __dirname = path.resolve(process.cwd(), '07.spoke.unit')
const PKG_ROOT = path.resolve(__dirname, '..')

const UUID_LOOP_B4 = '01950f40-d400-7abc-8def-012345678901'

const seedCast = async () => {
    await sim.hunt(ActCst.PURGE_CAST, {})
    sim.state.value.spoke.settlementEpoch = 0
    sim.state.value.spoke.preparedIntents = {}
    sim.state.value.spoke.committedReceipts = {}
    sim.state.value.spoke.committedOrder = []
    sim.state.value.spoke.quarantinedSparks = []

    await sim.hunt(ActCst.REGISTER_ACTOR, {
        dat: {
            actorId: 'gentleman_01',
            displayName: 'Gentleman',
            surfaceWant: '',
            actualWant: '',
            somatic: {
                availableArms: 2,
                bannedKineticVerbs: [],
                visualAcuityBp: 10000,
                auditoryThresholdCdB: 800,
                vocalImpairmentFlag: false,
            },
            inventory: [
                { slotId: 'hand_l', itemId: 'flashlight_01', occupiesHands: 1 },
                { slotId: 'hand_r', itemId: 'mooring_knife', occupiesHands: 1 },
            ],
            voiceRail: {
                registerTag: 'clipped',
                idiolectTics: [],
                bannedVocabulary: [],
            },
            escalationCeiling: { maxTier: 3, breakCondition: '' },
            refusalVectors: [],
        },
    })
    await sim.hunt(ActCst.REGISTER_ACTOR, {
        dat: {
            actorId: 'girl_01',
            displayName: 'Girl',
            surfaceWant: '',
            actualWant: '',
            somatic: {
                availableArms: 2,
                bannedKineticVerbs: [],
                visualAcuityBp: 9500,
                auditoryThresholdCdB: 1000,
                vocalImpairmentFlag: true,
            },
            inventory: [
                { slotId: 'hand_l', itemId: 'carryon_bag', occupiesHands: 1 },
            ],
            voiceRail: {
                registerTag: 'curious',
                idiolectTics: [],
                bannedVocabulary: [],
            },
            escalationCeiling: { maxTier: 3, breakCondition: '' },
            refusalVectors: [],
        },
    })
}

describe('Phase 10 :: 07.spoke.unit Local-vs-Loopback Parity, Hygiene & 4-Gate Certification Summary', () => {
    afterEach(async () => {
        await sim.hunt(ActSpk.STOP_LOOPBACK_SPOKE, {})
        delete (globalThis as any).LIBRARY
        delete (global as any).LIBRARY
    })

    it('matches bit-identical anchor, provenance, and Beat 4 2PC settlement digests over ephemeral 127.0.0.1:0 loopback', async () => {
        await seedCast()
        const started = await sim.hunt(ActSpk.START_LOOPBACK_SPOKE, {
            dat: { host: '127.0.0.1', port: 0 },
        })
        const { baseUrl } = started.spkBit.dat

        const directAnchor = (
            await sim.hunt(ActSpk.ANCHOR_SPOKE, { src: 'loop_parity' })
        ).spkBit.dat
        const httpAnchorResp = await fetch(
            `${baseUrl}/spoke/anchor?sceneId=loop_parity`,
        )
        expect(httpAnchorResp.status).toBe(200)
        expect(httpAnchorResp.headers.get('cache-control')).toBe('no-store')
        const httpAnchor = (await httpAnchorResp.json()) as any
        expect(httpAnchor.stateSnapshotHash).toBe(
            directAnchor.stateSnapshotHash,
        )
        expect(httpAnchor.persisted).toBe(false)

        const httpProvResp = await fetch(`${baseUrl}/spoke/verify`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        })
        const httpProv = (await httpProvResp.json()) as any
        expect(httpProv.ok).toBe(true)
        expect(httpProv.hearsayDecaySeries).toEqual([10000, 8000, 6400, 5120])
        expect(httpProv.noisyOrDuplicateBp).toBe(8000)
        expect(httpProv.noisyOrIndependentBp).toBe(9280)
        expect(httpProv.persisted).toBe(false)

        const beat4 = {
            idempotencyKey: UUID_LOOP_B4,
            sceneId: 'loop_parity',
            expectedHRoot: directAnchor.stateSnapshotHash,
            expectedEpoch: 0,
            somaticUpdates: [
                {
                    actorId: 'gentleman_01',
                    tier: 'TIER_3_CANON' as const,
                    dropItemIds: ['flashlight_01'],
                    somaticPatch: {
                        availableArms: 1,
                        bannedKineticVerbs: ['grip_left'],
                    },
                },
            ],
            horizonUpdates: [
                {
                    holderId: 'girl_01',
                    topicId: 'gate_monster',
                    horizon: EpistemicHorizonEnum.FACTUAL_WITNESS,
                    proposition: 'monster behind chain-link gate',
                    tier: 'TIER_3_CANON' as const,
                },
            ],
        }

        const prepResp = await fetch(`${baseUrl}/spoke/prepare`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(beat4),
        })
        const prepJson = (await prepResp.json()) as any
        expect(prepResp.status).toBe(200)
        expect(prepResp.headers.get('cache-control')).toBe('no-store')
        expect(prepJson.persisted).toBe(false)
        expect(prepJson.payloadDigest).toBe(
            computeEpistemicSettlementDigest(beat4),
        )

        const commitResp = await fetch(`${baseUrl}/spoke/commit`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(beat4),
        })
        const commitJson = (await commitResp.json()) as any
        expect(commitResp.status).toBe(200)
        expect(commitResp.headers.get('cache-control')).toBe('no-store')
        expect(commitJson.persisted).toBe(true)
        expect(commitJson.replayed).toBe(false)
        expect(commitJson.resultingHRoot).toBe(prepJson.projectedHRoot)

        const replayResp = await fetch(`${baseUrl}/spoke/commit`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(beat4),
        })
        const replayJson = (await replayResp.json()) as any
        expect(replayResp.status).toBe(200)
        expect(replayJson.replayed).toBe(true)
        expect(replayJson.resultingHRoot).toBe(commitJson.resultingHRoot)
    })

    it('certifies zero src/, zero compiled artifacts, V8 subpath hygiene, zero circular hunt.js, and pure 7-bit ASCII', () => {
        expect(fs.existsSync(path.join(PKG_ROOT, 'src'))).toBe(false)

        for (const sub of ['', 'buz', 'fce']) {
            const dir = path.join(__dirname, sub)
            for (const entry of fs.readdirSync(dir)) {
                expect(entry.endsWith('.js')).toBe(false)
                expect(entry.endsWith('.d.ts')).toBe(false)
            }
        }

        const pkg = JSON.parse(
            fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8'),
        )
        const exp = pkg.exports ?? {}
        expect(exp['./spoke-ingress']?.import).toBe(
            './07.spoke.unit/buz/ingress.buzz.ts',
        )
        expect(exp['./spoke-scrim']?.import).toBe(
            './07.spoke.unit/buz/scrim.buzz.ts',
        )
        expect(exp['./spoke-settlement']?.import).toBe(
            './07.spoke.unit/buz/settlement.buzz.ts',
        )
        expect(JSON.stringify(exp)).not.toContain('loopback.buzz')

        const menuSpokePath = path.join(
            PKG_ROOT,
            '98.menu.unit/buz/menu.spoke.ts',
        )
        const menuSrc = fs.readFileSync(menuSpokePath, 'utf8')
        expect(menuSrc).not.toMatch(/from\s+['"]node:/)
        expect(menuSrc).not.toMatch(/\bBuffer\b/)
        expect(menuSrc).not.toMatch(/console\.(log|warn|error)/)
        expect(menuSrc).not.toMatch(/process\.stdout\.write/)
        expect(menuSrc).not.toMatch(/\.localeCompare\(/)
        expect(menuSrc).not.toMatch(/Math\.random\(\)/)
        expect(menuSrc).not.toContain('../../hunt.js')
        expect(menuSrc).not.toContain('loopback.buzz')
        for (let i = 0; i < menuSrc.length; i++) {
            expect(menuSrc.charCodeAt(i)).toBeLessThanOrEqual(0x7f)
        }
    })

    it('runs Spoke 3 Certification Summary side-effect-free across offline (3/4 LOCAL_READY) and online (4/4 READY) modes', async () => {
        await seedCast()
        const snapVerBefore = sim.state.value.cast.snapshotVersion
        const spokeEpochBefore = sim.state.value.spoke.settlementEpoch
        const validatedBefore = sim.state.value.spoke.validatedCount

        // 1. Offline mode (edge unreachable -> 3/4 LOCAL_READY)
        const offlineReport = await runSpoke3CertificationSummary(sim.state, {
            edgeBaseUrl: 'http://127.0.0.1:8787',
            fetchFn: (async () => {
                throw new Error('ECONNREFUSED')
            }) as unknown as typeof fetch,
        })
        expect(offlineReport.readiness).toBe('LOCAL_READY')
        expect(offlineReport.passedCount).toBe(3)
        expect(offlineReport.totalCount).toBe(4)
        expect(offlineReport.gates[0].statusTag).toBe('OK')
        expect(offlineReport.gates[1].statusTag).toBe('OK')
        expect(offlineReport.gates[2].statusTag).toBe('OK')
        expect(offlineReport.gates[3].statusTag).toBe('OFFLINE')

        const offlineLines = formatSpoke3CertificationLines(offlineReport)
        expect(offlineLines.some((l) => l.includes('[LOCAL_READY] 3/4'))).toBe(
            true,
        )
        for (const l of offlineLines) {
            expect(/^[\x00-\x7F]*$/.test(l)).toBe(true)
        }

        // 2. Online mode (edge /spoke/health returns 200 -> 4/4 READY)
        const onlineReport = await runSpoke3CertificationSummary(sim.state, {
            edgeBaseUrl: 'http://127.0.0.1:8787',
            fetchFn: (async () =>
                ({
                    status: 200,
                    json: async () => ({
                        ok: true,
                        persisted: false,
                        wireVersion: SPOKE3_WIRE_VERSION,
                    }),
                }) as Response) as unknown as typeof fetch,
        })
        expect(onlineReport.readiness).toBe('READY')
        expect(onlineReport.passedCount).toBe(4)
        expect(onlineReport.gates[3].statusTag).toBe('OK')

        const onlineLines = formatSpoke3CertificationLines(onlineReport)
        expect(onlineLines.some((l) => l.includes('[READY] 4/4'))).toBe(true)
        for (const l of onlineLines) {
            expect(/^[\x00-\x7F]*$/.test(l)).toBe(true)
        }

        // 3. Interactive Blessed menu selection emits pure 7-bit ASCII lines to cns00
        const consoleLines: string[] = []
        const choices = ['Spoke 3 Certification Summary', 'FOCUS MENU']
        ;(globalThis as any).LIBRARY = {
            hunt: async (type: string, bale: any) => {
                if (type === '[Grid action] Update Grid') {
                    return { grdBit: { dat: { x: 0, y: 4 } } }
                }
                if (type === '[Open action] Open Choice') {
                    return { chcBit: { src: choices.shift() ?? 'FOCUS MENU' } }
                }
                if (type === '[Console action] Update Console') {
                    consoleLines.push(String(bale?.src ?? ''))
                }
                return {}
            },
        }
        const origFetch = globalThis.fetch
        globalThis.fetch = (async () =>
            ({
                status: 200,
                json: async () => ({
                    ok: true,
                    persisted: false,
                    wireVersion: SPOKE3_WIRE_VERSION,
                }),
            }) as Response) as unknown as typeof fetch
        try {
            const mockSte: any = {
                value: sim.state.value,
                hunt: async (type: string, bale: any) => {
                    if (type === '[Menu action] Update Menu') return {}
                    return sim.hunt(type, bale)
                },
            }
            await spokeMenu(
                new MenuModel(),
                { idx: 'p10-summary' } as any,
                mockSte,
            )
        } finally {
            globalThis.fetch = origFetch
        }

        expect(
            consoleLines.some((l) =>
                l.includes(
                    ':: SPOKE 3 CERTIFICATION SUMMARY (000.series-focus)',
                ),
            ),
        ).toBe(true)
        expect(
            consoleLines.some((l) =>
                l.includes('>> Readiness: [READY] 4/4 GATES VERIFIED'),
            ),
        ).toBe(true)
        for (const l of consoleLines) {
            expect(/^[\x00-\x7F]*$/.test(l)).toBe(true)
        }

        // Zero mutation on live cast or spoke state across all 3 runs
        expect(sim.state.value.cast.snapshotVersion).toBe(snapVerBefore)
        expect(sim.state.value.spoke.settlementEpoch).toBe(spokeEpochBefore)
        expect(sim.state.value.spoke.validatedCount).toBe(validatedBefore)
    })
})
