import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import sim, {
    ActCst,
    ActSpk,
    EpistemicHorizonEnum,
    computeEpistemicSettlementDigest,
    getActiveSpoke3LoopbackHandle,
    isValidUuidV7,
} from '../hunt.js'
import * as ActSpkMirror from '../act/spoke.action.js'
import { spokeMenu } from '../98.menu.unit/buz/menu.spoke.js'
import { MenuModel } from '../98.menu.unit/menu.model.js'

const __dirname = path.resolve(process.cwd(), '07.spoke.unit')

const UUID_BEAT4 = '01950f40-1000-7abc-8def-0123456789ab'
const UUID_DRIFT = '01950f40-2000-7abc-8def-0123456789cd'
const UUID_SAT = '01950f40-3000-7abc-8def-0123456789ef'
const UUID_VOCAL = '01950f40-4000-7abc-8def-012345678901'
const UUID_HTTP = '01950f40-5000-7abc-8def-012345678902'

const seedExtractionCast = async () => {
    await sim.hunt(ActCst.PURGE_CAST, {})
    await sim.hunt(ActCst.REGISTER_ACTOR, {
        dat: {
            actorId: 'gentleman_01',
            displayName: 'Gentleman',
            surfaceWant: 'Keep the girl calm',
            actualWant: 'Reach the boat unseen',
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
            surfaceWant: 'Stay close',
            actualWant: 'Get out safely',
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
                registerTag: 'inquisitive',
                idiolectTics: [],
                bannedVocabulary: [],
            },
            escalationCeiling: { maxTier: 3, breakCondition: '' },
            refusalVectors: [],
        },
    })
}

const connectRawWsAndReadFirstTextFrame = (
    host: string,
    port: number,
    reqPath: string,
): Promise<{
    ready: Promise<void>
    firstFrame: Promise<string>
    close: () => void
}> => {
    const socket = net.createConnection({ host, port })
    let rawBuf = Buffer.alloc(0)
    let upgraded = false

    let resolveReady: () => void
    let rejectReady: (err: Error) => void
    const ready = new Promise<void>((res, rej) => {
        resolveReady = res
        rejectReady = rej
    })

    let resolveFrame: (txt: string) => void
    let rejectFrame: (err: Error) => void
    const firstFrame = new Promise<string>((res, rej) => {
        resolveFrame = res
        rejectFrame = rej
    })

    socket.on('connect', () => {
        const key = Buffer.from('0123456789abcdef').toString('base64')
        socket.write(
            `GET ${reqPath} HTTP/1.1\r\n` +
                `Host: ${host}:${port}\r\n` +
                'Upgrade: websocket\r\n' +
                'Connection: Upgrade\r\n' +
                `Sec-WebSocket-Key: ${key}\r\n` +
                'Sec-WebSocket-Version: 13\r\n\r\n',
        )
    })

    socket.on('data', (chunk: Buffer) => {
        rawBuf = Buffer.concat([rawBuf, chunk])
        if (!upgraded) {
            const sep = rawBuf.indexOf('\r\n\r\n')
            if (sep >= 0) {
                const headerStr = rawBuf.slice(0, sep).toString('utf8')
                if (!headerStr.includes('101 Switching Protocols')) {
                    rejectReady(new Error('WS upgrade failed: ' + headerStr))
                    return
                }
                upgraded = true
                rawBuf = rawBuf.slice(sep + 4)
                resolveReady()
            }
        }
        if (upgraded && rawBuf.length >= 2) {
            let len = rawBuf[1] & 0x7f
            let offset = 2
            if (len === 126) {
                if (rawBuf.length < 4) return
                len = rawBuf.readUInt16BE(2)
                offset = 4
            } else if (len === 127) {
                if (rawBuf.length < 10) return
                len = Number(rawBuf.readBigUInt64BE(2))
                offset = 10
            }
            if (rawBuf.length >= offset + len) {
                const text = rawBuf.slice(offset, offset + len).toString('utf8')
                resolveFrame(text)
            }
        }
    })

    socket.on('error', (err) => {
        rejectReady(err)
        rejectFrame(err)
    })

    return Promise.resolve({
        ready,
        firstFrame,
        close: () => socket.destroy(),
    })
}

describe('Phase 2 :: 07.spoke.unit (2PC Epistemic Settlement & Local Loopback 8791)', () => {
    afterEach(async () => {
        await sim.hunt(ActSpk.STOP_LOOPBACK_SPOKE, {})
        delete (globalThis as any).LIBRARY
        delete (global as any).LIBRARY
    })

    it('mirrors all 12 Phase 1 + Phase 2 action constants 1-to-1 and validates RFC 9562 UUIDv7 keys', () => {
        const allKeys = [
            'INIT_SPOKE',
            'VALIDATE_INGRESS_SPOKE',
            'HEALTH_SPOKE',
            'ANCHOR_SPOKE',
            'VERIFY_PROVENANCE_SPOKE',
            'SCRIM_TURN_SPOKE',
            'TOGGLE_SPOKE',
            'PREPARE_SPOKE_SETTLEMENT',
            'COMMIT_SPOKE_SETTLEMENT',
            'LIST_SPOKE_SETTLEMENTS',
            'START_LOOPBACK_SPOKE',
            'STOP_LOOPBACK_SPOKE',
        ]
        for (const k of allKeys) {
            expect((ActSpkMirror as any)[k]).toBe((ActSpk as any)[k])
        }
        expect(isValidUuidV7(UUID_BEAT4)).toBe(true)
        expect(isValidUuidV7('not-a-uuid')).toBe(false)
        expect(isValidUuidV7('550e8400-e29b-41d4-a716-446655440000')).toBe(
            false,
        )
    })

    it('runs zero-mutation PREPARE, commits Beat 4 atomically, enforces Three-Tier Projection Policy, and deduplicates UUIDv7 replays', async () => {
        await seedExtractionCast()
        const anchor0 = (await sim.hunt(ActSpk.ANCHOR_SPOKE, { src: 'beat4' }))
            .spkBit.dat
        const baseHRoot = anchor0.stateSnapshotHash
        const baseEpoch = sim.state.value.spoke.settlementEpoch

        const beat4Envelope = {
            idempotencyKey: UUID_BEAT4,
            sceneId: 'ch01_beat04',
            expectedHRoot: baseHRoot,
            expectedEpoch: baseEpoch,
            somaticUpdates: [
                {
                    actorId: 'gentleman_01',
                    tier: 'TIER_3_CANON' as const,
                    dropItemIds: ['flashlight_01'],
                    somaticPatch: {
                        availableArms: 1,
                        bannedKineticVerbs: ['two_hand_vault', 'grip_left'],
                    },
                },
            ],
            horizonUpdates: [
                {
                    holderId: 'girl_01',
                    topicId: 'perimeter_monster',
                    horizon: EpistemicHorizonEnum.FACTUAL_WITNESS,
                    proposition: 'monster lunged at perimeter gate',
                    tier: 'TIER_3_CANON' as const,
                },
            ],
            notes: [
                {
                    sparkId: 'sp_noise_01',
                    tier: 'TIER_1_NOISE' as const,
                    summary: 'incidental coat rustle',
                },
                {
                    sparkId: 'sp_harvest_01',
                    actorId: 'gentleman_01',
                    tier: 'TIER_2_HARVEST' as const,
                    summary: 'recurring protective posture motif',
                },
            ],
        }

        // PREPARE must succeed with persisted=false and zero live cast mutation
        const prep = await sim.hunt(ActSpk.PREPARE_SPOKE_SETTLEMENT, {
            dat: beat4Envelope,
        })
        expect(prep.spkBit.val).toBe(200)
        expect(prep.spkBit.dat.persisted).toBe(false)
        expect(prep.spkBit.dat.prepared).toBe(true)
        expect(prep.spkBit.dat.appliedTier3Count).toBe(2)
        expect(prep.spkBit.dat.quarantinedTier2Count).toBe(1)
        expect(prep.spkBit.dat.discardedTier1Count).toBe(1)
        expect(prep.spkBit.dat.payloadDigest).toBe(
            computeEpistemicSettlementDigest(beat4Envelope),
        )

        const anchorAfterPrep = (
            await sim.hunt(ActSpk.ANCHOR_SPOKE, { src: 'beat4' })
        ).spkBit.dat
        expect(anchorAfterPrep.stateSnapshotHash).toBe(baseHRoot)
        expect(
            sim.state.value.cast.actors.gentleman_01.somatic.availableArms,
        ).toBe(2)

        // COMMIT applies Beat 4 atomically, drops flashlight, locks off-hand, and re-seals H_root
        const commit1 = await sim.hunt(ActSpk.COMMIT_SPOKE_SETTLEMENT, {
            dat: beat4Envelope,
        })
        expect(commit1.spkBit.val).toBe(200)
        expect(commit1.spkBit.dat.replayed).toBe(false)
        expect(commit1.spkBit.dat.previousHRoot).toBe(baseHRoot)
        expect(commit1.spkBit.dat.resultingHRoot).not.toBe(baseHRoot)
        expect(commit1.spkBit.dat.settlementEpoch).toBe(baseEpoch + 1)
        expect(
            sim.state.value.cast.actors.gentleman_01.somatic.availableArms,
        ).toBe(1)
        expect(sim.state.value.cast.actors.gentleman_01.inventory.length).toBe(
            1,
        )
        expect(
            sim.state.value.cast.beliefs.girl_01.perimeter_monster.horizon,
        ).toBe(EpistemicHorizonEnum.FACTUAL_WITNESS)

        // Identical UUIDv7 replay returns cached receipt (replayed: true) without bumping epoch
        const replay = await sim.hunt(ActSpk.COMMIT_SPOKE_SETTLEMENT, {
            dat: beat4Envelope,
        })
        expect(replay.spkBit.val).toBe(200)
        expect(replay.spkBit.dat.replayed).toBe(true)
        expect(replay.spkBit.dat.settlementEpoch).toBe(baseEpoch + 1)
        expect(sim.state.value.spoke.settlementEpoch).toBe(baseEpoch + 1)

        // Reusing the same UUIDv7 key with a tampered payload fails closed with 409
        const tampered = await sim.hunt(ActSpk.COMMIT_SPOKE_SETTLEMENT, {
            dat: {
                ...beat4Envelope,
                notes: [
                    {
                        sparkId: 'sp_tamper',
                        tier: 'TIER_3_CANON',
                        summary: 'mutated payload',
                    },
                ],
            },
        })
        expect(tampered.spkBit.val).toBe(409)
        expect(tampered.spkBit.dat.code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH')
    })

    it('rejects hand-capacity SAT violations (422), vocal-impairment hearsay (422), and H_root/epoch drift (409) with zero mutation', async () => {
        await seedExtractionCast()
        const anchor0 = (await sim.hunt(ActSpk.ANCHOR_SPOKE, {})).spkBit.dat
        const hRoot0 = anchor0.stateSnapshotHash

        // Hand-capacity SAT failure: lowering availableArms to 1 while still holding 2 items
        const satFail = await sim.hunt(ActSpk.PREPARE_SPOKE_SETTLEMENT, {
            dat: {
                idempotencyKey: UUID_SAT,
                sceneId: 'ch01_sat',
                somaticUpdates: [
                    {
                        actorId: 'gentleman_01',
                        somaticPatch: { availableArms: 1 },
                    },
                ],
            },
        })
        expect(satFail.spkBit.val).toBe(422)
        expect(satFail.spkBit.dat.code).toBe('SOMATIC_HAND_CAPACITY_EXCEEDED')

        // Vocal-impairment hearsay feasibility block: girl_01 has vocalImpairmentFlag=true
        const vocalFail = await sim.hunt(ActSpk.PREPARE_SPOKE_SETTLEMENT, {
            dat: {
                idempotencyKey: UUID_VOCAL,
                sceneId: 'ch01_vocal',
                beliefUpdates: [
                    {
                        holderId: 'gentleman_01',
                        topicId: 'harbor_rumor',
                        proposition: 'rumored launch delay',
                        horizon: EpistemicHorizonEnum.RUMOR_ONLY,
                        confidenceBp: 8000,
                        sourceEventId: 'evt_vocal_01',
                        sourceType: 'HEARSAY',
                        hopCount: 1,
                        speakerActorId: 'girl_01',
                    },
                ],
            },
        })
        expect(vocalFail.spkBit.val).toBe(422)
        expect(vocalFail.spkBit.dat.code).toBe(
            'VOCAL_IMPAIRMENT_HEARSAY_BLOCKED',
        )

        // 409 CANON_HASH_DRIFT & 409 EPOCH_CONFLICT
        const hashDrift = await sim.hunt(ActSpk.PREPARE_SPOKE_SETTLEMENT, {
            dat: {
                idempotencyKey: UUID_DRIFT,
                sceneId: 'ch01_drift',
                expectedHRoot: '0'.repeat(64),
            },
        })
        expect(hashDrift.spkBit.val).toBe(409)
        expect(hashDrift.spkBit.dat.code).toBe('CANON_HASH_DRIFT')

        const epochDrift = await sim.hunt(ActSpk.COMMIT_SPOKE_SETTLEMENT, {
            dat: {
                idempotencyKey: UUID_DRIFT,
                sceneId: 'ch01_drift',
                expectedEpoch: 9999,
            },
        })
        expect(epochDrift.spkBit.val).toBe(409)
        expect(epochDrift.spkBit.dat.code).toBe('EPOCH_CONFLICT')

        const anchorAfter = (await sim.hunt(ActSpk.ANCHOR_SPOKE, {})).spkBit.dat
        expect(anchorAfter.stateSnapshotHash).toBe(hRoot0)
    })

    it('serves live ephemeral 127.0.0.1:0 HTTP 2PC settlement and role-scrimmed GM_ROOT vs ACTOR_VIEW WebSockets', async () => {
        await seedExtractionCast()
        const started = await sim.hunt(ActSpk.START_LOOPBACK_SPOKE, {
            dat: { host: '127.0.0.1', port: 0 },
        })
        const { host, port, baseUrl } = started.spkBit.dat
        expect(port).toBeGreaterThan(0)

        const healthRes = await fetch(`${baseUrl}/spoke/health`)
        expect(healthRes.status).toBe(200)
        expect(healthRes.headers.get('cache-control')).toBe('no-store')

        const prepRes = await fetch(`${baseUrl}/spoke/prepare`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                idempotencyKey: UUID_HTTP,
                sceneId: 'ch01_http',
                horizonUpdates: [
                    {
                        holderId: 'girl_01',
                        topicId: 'tarmac_shadow',
                        horizon: EpistemicHorizonEnum.PARTIAL_FACT,
                        proposition: 'movement behind hangar pillar',
                    },
                ],
            }),
        })
        expect(prepRes.status).toBe(200)

        const commitRes = await fetch(`${baseUrl}/spoke/commit`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                idempotencyKey: UUID_HTTP,
                sceneId: 'ch01_http',
            }),
        })
        expect(commitRes.status).toBe(200)
        const commitJson = (await commitRes.json()) as any
        expect(commitJson.ok).toBe(true)
        expect(commitJson.replayed).toBe(false)

        // Verify live GM_ROOT vs ACTOR_VIEW WebSocket scrimming
        const gmWs = await connectRawWsAndReadFirstTextFrame(
            host,
            port,
            '/api/scene/ch01_ws/ws?role=GM_ROOT',
        )
        const actorWs = await connectRawWsAndReadFirstTextFrame(
            host,
            port,
            '/api/scene/ch01_ws/ws?role=ACTOR_VIEW&observerId=girl_01',
        )
        await Promise.all([gmWs.ready, actorWs.ready])

        const handle = getActiveSpoke3LoopbackHandle()!
        expect(handle.getConnectedSocketCount('ch01_ws')).toBe(2)

        const sent = handle.broadcastTurn(
            'ch01_ws',
            {
                turnId: 'turn_ws_01',
                actorId: 'gentleman_01',
                fencingEpoch: 4,
                envelope: {
                    turnId: 'turn_ws_01',
                    actorId: 'gentleman_01',
                    spokenText: 'Keep walking toward the pier.',
                    extractedMotorActions: ['walk'],
                    cameraParenthetical: 'hidden fear of fence breach',
                    interlocutorPercept: 'walks steadily ahead',
                    vocalEnergyCdB: 5300,
                },
                perceptionsByActor: {
                    girl_01: {
                        observerId: 'girl_01',
                        sourceActorId: 'gentleman_01',
                        heardText: 'Keep walking toward the pier.',
                        seenActions: ['walk'],
                        microTells: [],
                        interlocutorPercept: 'walks steadily ahead',
                        acousticHeard: true,
                        opticalSeen: true,
                        acousticClarity: 'CLEAR',
                        visualQualityBp: 9400,
                    },
                },
            } as any,
            4,
        )
        expect(sent).toBe(2)

        const gmPayload = JSON.parse(await gmWs.firstFrame)
        const actorPayload = JSON.parse(await actorWs.firstFrame)
        expect(gmPayload.role).toBe('GM_ROOT')
        expect(gmPayload.cameraParenthetical).toBe(
            'hidden fear of fence breach',
        )
        expect(actorPayload.role).toBe('ACTOR_VIEW')
        expect('cameraParenthetical' in actorPayload).toBe(false)
        expect(JSON.stringify(actorPayload)).not.toContain('hidden fear')

        gmWs.close()
        actorWs.close()
        await sim.hunt(ActSpk.STOP_LOOPBACK_SPOKE, {})
        expect(getActiveSpoke3LoopbackHandle()).toBeNull()
    })

    it('exercises Phase 2 Blessed menu controls cleanly in pure 7-bit ASCII and maintains 100% V8 static purity', async () => {
        await seedExtractionCast()
        const lines: string[] = []
        const choices = [
            'Dry-Run Epistemic Prepare',
            'Simulate 409 Epoch Drift Rejection',
            'FOCUS MENU',
        ]
        ;(globalThis as any).LIBRARY = {
            hunt: async (type: string, bale: any) => {
                if (type === '[Grid action] Update Grid') {
                    return { grdBit: { dat: { x: 0, y: 4 } } }
                }
                if (type === '[Open action] Open Choice') {
                    return { chcBit: { src: choices.shift() ?? 'FOCUS MENU' } }
                }
                if (type === '[Console action] Update Console') {
                    lines.push(String(bale?.src ?? ''))
                }
                return {}
            },
        }

        const mockSte: any = {
            hunt: async (type: string, bale: any) => {
                if (type === '[Menu action] Update Menu') return {}
                return sim.hunt(type, bale)
            },
        }
        await spokeMenu(new MenuModel(), { idx: 'p2-menu' } as any, mockSte)
        expect(lines.some((l) => l.includes('[PREPARE] HTTP 200'))).toBe(true)
        expect(lines.some((l) => l.includes('[COMMIT] HTTP 200'))).toBe(true)
        expect(lines.some((l) => l.includes('[DRIFT] HTTP 409'))).toBe(true)
        for (const l of lines) {
            expect(/^[\x00-\x7F]*$/.test(l)).toBe(true)
        }

        // Static V8 portability check across settlement.buzz.ts & loopback.buzz.ts
        const settlementSrc = fs.readFileSync(
            path.join(__dirname, 'buz/settlement.buzz.ts'),
            'utf8',
        )
        expect(settlementSrc).not.toMatch(/from\s+['"]node:/)
        expect(settlementSrc).not.toMatch(/\bBuffer\b/)
        expect(settlementSrc).not.toMatch(/console\.(log|warn|error)/)

        const loopbackSrc = fs.readFileSync(
            path.join(__dirname, 'buz/loopback.buzz.ts'),
            'utf8',
        )
        expect(loopbackSrc).not.toMatch(/from\s+['"]node:/)
        expect(loopbackSrc).toContain("import('node:http')")
        expect(loopbackSrc).not.toMatch(/console\.(log|warn|error)/)
    })
})
