import { DurableObject } from 'cloudflare:workers'
import {
    compileActorContextPure,
    evaluatePathPure,
    evaluateWitnessSweepPure,
    EpistemicHorizonEnum,
    hasLineOfSight,
    lintSomaticTurnPure,
    packAxial,
    resolveDisplacement,
    scanEpistemicLeakPure,
    sortLockOrder,
    transformForObserverPure,
    unpackAxial,
    verifyCallStackPure,
    verifyFencingEpoch,
    type ActorDossier,
    type ActorPlacement,
    type BeliefRecord,
    type CallStackTrace,
    type CharacterTurnEnvelope,
    type EpistemicTranscriptEntry,
    type FacingSector,
    type HexCell,
    type PortalOccluder,
    type RoomLattice,
    type TransformedObserverPercept,
    type TwoPhaseTx,
    type UnresolvedMysteryContract,
    SPOKE3_WIRE_VERSION,
    buildSpoke3AnchorPure,
    buildSpoke3HealthPure,
    verifyBeliefProvenancePure,
    type SpokeState,
    type QuarantineSparkNote,
} from '@camp_candor/006.focus/hunt'
import { sanitizeSceneId } from '@camp_candor/006.focus/spoke-ingress'
import { formatRoleScrimmedTurn } from '@camp_candor/006.focus/spoke-scrim'
import {
    commitSpokeSettlementPure,
    prepareSpokeSettlementPure,
} from '@camp_candor/006.focus/spoke-settlement'
import type { FocusWorkerEnv } from '../tools.custom.js'
import {
    ARBITER_SCHEMA_VERSION,
    bootstrapArbiterSchema,
    hydrateArbiterStateFromSql,
    insertTranscriptRow,
    rebuildRoomLattice,
    upsertActorVectorRow,
    upsertLeaseRow,
    upsertPortalRow,
    upsertSceneMetaRow,
    type HydratedArbiterState,
    type HydratedSceneMeta,
} from './arbiter.schema.js'

export const DEFAULT_LEASE_TTL_MS = 5_000
export const DEFAULT_SCENE_IDLE_TTL_MS = 30 * 60 * 1000

// ----------------------------------------------------------------------------
// :: PHASE 9: HIBERNATABLE OBSERVER SOCKET CONTRACT
// ----------------------------------------------------------------------------

export type ObserverSocketRole = 'GM_ROOT' | 'ACTOR_VIEW'

export interface ObserverSocketAttachment {
    clientId: string
    role: ObserverSocketRole
    viewerActorId: string
    epoch: number
}

export const MAX_WS_ATTACHMENT_BYTES = 2048

const SCENE_REGISTRY_DDL = `CREATE TABLE IF NOT EXISTS scene_registry (scene_id TEXT PRIMARY KEY, actor_ids_json TEXT NOT NULL, expires_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`

const CREATE_FOCUS_SPOKE_META_SQL = `
CREATE TABLE IF NOT EXISTS focus_spoke_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    settlement_epoch INTEGER NOT NULL,
    spoke_enabled INTEGER NOT NULL,
    h_root TEXT NOT NULL,
    updated_at INTEGER NOT NULL
)`

const CREATE_FOCUS_SPOKE_SETTLEMENTS_SQL = `
CREATE TABLE IF NOT EXISTS focus_spoke_settlements (
    idempotency_key TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    payload_digest TEXT NOT NULL,
    record_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
)`

const CREATE_FOCUS_SPOKE_SPARKS_SQL = `
CREATE TABLE IF NOT EXISTS focus_spoke_sparks (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    spark_id TEXT NOT NULL,
    actor_id TEXT,
    tier TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at INTEGER NOT NULL
)`

const DEFAULT_SCRATCH_TTL_MS = 24 * 60 * 60 * 1000
const DEFAULT_SPOKE_SCENE_ID = 'default-scene'

const createEmptySpokeModel = (): SpokeState => ({
    idx: '07.spoke',
    spokeEnabled: true,
    wireVersion: SPOKE3_WIRE_VERSION,
    validatedCount: 0,
    rejectedCount: 0,
    healthProbeCount: 0,
    anchorProbeCount: 0,
    provenanceAuditCount: 0,
    scrimProjectionCount: 0,
    settlementEpoch: 0,
    preparedIntents: {},
    committedReceipts: {},
    committedOrder: [],
    quarantinedSparks: [],
    loopbackRunning: false,
    loopbackHost: '127.0.0.1',
    loopbackPort: 8791,
})

const jsonResponse = (payload: unknown, status = 200): Response =>
    new Response(JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8' },
    })

export class SceneArbiterDO extends DurableObject<FocusWorkerEnv> {
    private state: HydratedArbiterState = {
        meta: null,
        actors: {},
        placements: {},
        beliefs: {},
        portals: {},
        transcript: [],
        transactions: {},
        leaseExpiries: {},
    }

    private activeLocks: Record<string, string> = {}

    private spokeModel: SpokeState = createEmptySpokeModel()

    private spokeSqlReady = false

    constructor(ctx: DurableObjectState, env: FocusWorkerEnv) {
        super(ctx, env)
        // Task 7.4: Hypervisor concurrency boot hydration barrier
        this.ctx.blockConcurrencyWhile(async () => {
            bootstrapArbiterSchema(this.ctx.storage.sql)
            this.ctx.storage.sql.exec(SCENE_REGISTRY_DDL)
            this.state = hydrateArbiterStateFromSql(this.ctx.storage.sql)
            this.rebuildActiveLocksFromTransactions()
            this.initAndHydrateSpoke3Ledger()
        })
    }

    /**
     * Defensively bootstraps the Spoke 3 SQLite tables. No-op when the legacy
     * mock storage stub lacks SQL support.
     */
    private ensureSpoke3Tables(): void {
        try {
            const sql = this.ctx.storage.sql
            if (!sql) {
                this.spokeSqlReady = false
                return
            }
            sql.exec(CREATE_FOCUS_SPOKE_META_SQL)
            sql.exec(CREATE_FOCUS_SPOKE_SETTLEMENTS_SQL)
            sql.exec(CREATE_FOCUS_SPOKE_SPARKS_SQL)
            this.spokeSqlReady = true
        } catch {
            this.spokeSqlReady = false
        }
    }

    /**
     * Cold-start hydration of the Spoke 3 2PC ledger so exact-once UUIDv7
     * replays, settlement epochs, and Tier 2 quarantined sparks survive
     * Durable Object hibernation and eviction.
     */
    private initAndHydrateSpoke3Ledger(): void {
        this.ensureSpoke3Tables()
        if (!this.spokeSqlReady) return
        try {
            const sql = this.ctx.storage.sql
            const metaRows = sql
                .exec(
                    'SELECT settlement_epoch, spoke_enabled, h_root FROM focus_spoke_meta WHERE id = 1',
                )
                .toArray() as any[]
            if (metaRows.length > 0) {
                const row = metaRows[0]
                this.spokeModel.settlementEpoch = Number(
                    row.settlement_epoch ?? 0,
                )
                this.spokeModel.spokeEnabled =
                    Number(row.spoke_enabled ?? 1) !== 0
            }

            const settlementRows = sql
                .exec(
                    'SELECT idempotency_key, status, payload_digest, record_json FROM focus_spoke_settlements ORDER BY updated_at ASC, idempotency_key ASC',
                )
                .toArray() as any[]
            for (const row of settlementRows) {
                const key = String(row.idempotency_key)
                let parsed: any = null
                try {
                    parsed = JSON.parse(String(row.record_json || 'null'))
                } catch {
                    parsed = null
                }
                if (!parsed) continue
                const status = String(row.status)
                if (status === 'PREPARED') {
                    this.spokeModel.preparedIntents[key] = parsed
                } else if (status === 'COMMITTED') {
                    this.spokeModel.committedReceipts[key] = parsed
                    if (!this.spokeModel.committedOrder.includes(key)) {
                        this.spokeModel.committedOrder.push(key)
                    }
                }
            }

            const sparkRows = sql
                .exec(
                    'SELECT spark_id, actor_id, tier, summary FROM focus_spoke_sparks ORDER BY seq ASC',
                )
                .toArray() as any[]
            for (const row of sparkRows) {
                const note: QuarantineSparkNote = {
                    sparkId: String(row.spark_id),
                    ...(row.actor_id !== null && row.actor_id !== undefined
                        ? { actorId: String(row.actor_id) }
                        : {}),
                    tier: String(row.tier) as QuarantineSparkNote['tier'],
                    summary: String(row.summary),
                }
                this.spokeModel.quarantinedSparks.push(note)
            }
        } catch {
            // defensive: keep an empty ledger if hydration rows are corrupt
        }
    }

    /**
     * Lightweight state bridge projecting the arbiter's SQLite-hydrated state
     * into the shape expected by the @camp_candor/006.focus pure Spoke 3
     * evaluators without duplicating any belief, SAT, or SHA-256 math.
     */
    private buildSpokeStateView(sceneId: string): any {
        const cast = {
            idx: 'cast00',
            actors: this.state.actors,
            beliefs: this.state.beliefs,
            mysteries: this.state.meta?.mysteries ?? {},
            stateSnapshotHash: this.state.meta?.snapshotHash ?? '',
            snapshotVersion: 0,
        }
        const sceneLifecycle = this.state.meta?.lifecycle ?? 'IDLE'
        const fencingEpoch = this.state.meta?.fencingEpoch ?? 0
        return {
            value: {
                cast,
                airlock: { violations: [] },
                conductor: {
                    scenes: {
                        [sceneId]: {
                            lifecycle: sceneLifecycle,
                            fencingEpoch,
                        },
                    },
                },
                spoke: this.spokeModel,
            },
        }
    }

    private resolveSpokeSceneId(request: Request, url: URL): string {
        const fromHeader =
            request.headers.get('X-Scene-Id') ??
            request.headers.get('x-scene-id')
        const fromQuery = url.searchParams.get('sceneId')
        return sanitizeSceneId(
            fromHeader ??
                fromQuery ??
                this.state.meta?.sceneId ??
                DEFAULT_SPOKE_SCENE_ID,
        )
    }

    private handleSpokeHealth(request: Request, url: URL): Response {
        const sceneId = this.resolveSpokeSceneId(request, url)
        const stateView = this.buildSpokeStateView(sceneId)
        const receipt = buildSpoke3HealthPure(
            this.spokeModel as any,
            sceneId,
            stateView,
        )
        return jsonResponse(receipt, 200)
    }

    private handleSpokeAnchor(request: Request, url: URL): Response {
        const sceneId = this.resolveSpokeSceneId(request, url)
        const stateView = this.buildSpokeStateView(sceneId)
        const receipt = buildSpoke3AnchorPure(
            this.spokeModel as any,
            sceneId,
            stateView,
        )
        return jsonResponse(receipt, 200)
    }

    private async handleSpokeVerify(request: Request): Promise<Response> {
        // Parse/discard optional body so malformed payloads never crash the DO.
        await request.json().catch(() => ({}))
        const sceneId = sanitizeSceneId(
            request.headers.get('X-Scene-Id') ?? this.state.meta?.sceneId,
        )
        const stateView = this.buildSpokeStateView(sceneId)
        const receipt = verifyBeliefProvenancePure(stateView)
        return jsonResponse(receipt, receipt.ok ? 200 : 422)
    }

    private async handleSpokePrepare(request: Request): Promise<Response> {
        const body = (await request.json().catch(() => ({}))) as any
        const sceneId = sanitizeSceneId(
            body?.sceneId ?? this.state.meta?.sceneId,
        )
        const stateView = this.buildSpokeStateView(sceneId)
        const result: any = prepareSpokeSettlementPure(
            this.spokeModel as any,
            body,
            stateView,
        )
        if (!result.ok) {
            return jsonResponse(result, result.httpStatus)
        }

        if (!this.spokeSqlReady) {
            this.ensureSpoke3Tables()
        }
        if (
            this.spokeSqlReady &&
            !this.spokeModel.committedReceipts[result.idempotencyKey]
        ) {
            const intent =
                this.spokeModel.preparedIntents[result.idempotencyKey]
            if (intent) {
                const nowMs = Date.now()
                this.ctx.storage.transactionSync(() => {
                    this.ctx.storage.sql.exec(
                        `INSERT INTO focus_spoke_settlements (idempotency_key, status, payload_digest, record_json, updated_at) VALUES (?, 'PREPARED', ?, ?, ?) ON CONFLICT(idempotency_key) DO UPDATE SET status = 'PREPARED', payload_digest = excluded.payload_digest, record_json = excluded.record_json, updated_at = excluded.updated_at`,
                        result.idempotencyKey,
                        String(result.payloadDigest ?? ''),
                        JSON.stringify(intent),
                        nowMs,
                    )
                })
            }
        }
        return jsonResponse(result, 200)
    }

    private async handleSpokeCommit(request: Request): Promise<Response> {
        const body = (await request.json().catch(() => ({}))) as any
        const sceneId = sanitizeSceneId(
            body?.sceneId ?? this.state.meta?.sceneId,
        )
        const stateView = this.buildSpokeStateView(sceneId)
        const beforeSparkCount = this.spokeModel.quarantinedSparks.length
        const result: any = commitSpokeSettlementPure(
            this.spokeModel as any,
            body,
            stateView,
        )
        if (!result.ok) {
            return jsonResponse(result, result.httpStatus)
        }
        if (result.replayed === true) {
            // Exact-once UUIDv7 replay directly from the hydrated ledger: zero writes.
            return jsonResponse(result, 200)
        }

        // Synchronize the committed Tier 3 cast projection back onto arbiter state.
        const updatedCast = stateView.value.cast
        this.state.actors = updatedCast.actors
        this.state.beliefs = updatedCast.beliefs
        if (this.state.meta) {
            this.state.meta.mysteries =
                updatedCast.mysteries ?? this.state.meta.mysteries
            const viewEpoch = Number(
                stateView.value.conductor?.scenes?.[sceneId]?.fencingEpoch ?? 0,
            )
            if (viewEpoch > this.state.meta.fencingEpoch) {
                this.state.meta.fencingEpoch = viewEpoch
            }
        }

        const newSparks =
            this.spokeModel.quarantinedSparks.slice(beforeSparkCount)
        if (!this.spokeSqlReady) {
            this.ensureSpoke3Tables()
        }
        if (this.spokeSqlReady) {
            const nowMs = Date.now()
            const defaultRoomId = this.state.meta?.roomId ?? 'default-room'
            this.ctx.storage.transactionSync(() => {
                const sql = this.ctx.storage.sql
                for (const actorId of Object.keys(this.state.actors)) {
                    const dossier = this.state.actors[actorId]
                    const placement = this.state.placements[actorId] ?? {
                        actorId,
                        roomId: defaultRoomId,
                        q: 0,
                        r: 0,
                        packedCell: packAxial(0, 0),
                        facing: 0 as FacingSector,
                    }
                    upsertActorVectorRow(
                        sql,
                        actorId,
                        dossier,
                        placement,
                        this.state.beliefs[actorId] || {},
                        nowMs,
                    )
                }
                if (this.state.meta) {
                    upsertSceneMetaRow(sql, this.state.meta)
                }
                sql.exec(
                    `INSERT INTO focus_spoke_meta (id, settlement_epoch, spoke_enabled, h_root, updated_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET settlement_epoch = excluded.settlement_epoch, spoke_enabled = excluded.spoke_enabled, h_root = excluded.h_root, updated_at = excluded.updated_at`,
                    this.spokeModel.settlementEpoch,
                    this.spokeModel.spokeEnabled ? 1 : 0,
                    String(result.resultingHRoot ?? ''),
                    nowMs,
                )
                sql.exec(
                    `INSERT INTO focus_spoke_settlements (idempotency_key, status, payload_digest, record_json, updated_at) VALUES (?, 'COMMITTED', ?, ?, ?) ON CONFLICT(idempotency_key) DO UPDATE SET status = 'COMMITTED', payload_digest = excluded.payload_digest, record_json = excluded.record_json, updated_at = excluded.updated_at`,
                    result.idempotencyKey,
                    String(result.payloadDigest ?? ''),
                    JSON.stringify(result),
                    nowMs,
                )
                for (const spark of newSparks) {
                    sql.exec(
                        `INSERT INTO focus_spoke_sparks (spark_id, actor_id, tier, summary, created_at) VALUES (?, ?, ?, ?, ?)`,
                        spark.sparkId,
                        spark.actorId ?? null,
                        spark.tier,
                        spark.summary,
                        nowMs,
                    )
                }
            })
        }

        return jsonResponse(result, 200)
    }

    private async handleSpokePurgeScratch(request: Request): Promise<Response> {
        const body = (await request.json().catch(() => ({}))) as any
        const cutoffMs =
            typeof body?.cutoffMs === 'number' && Number.isFinite(body.cutoffMs)
                ? Math.trunc(body.cutoffMs)
                : Date.now() - DEFAULT_SCRATCH_TTL_MS
        let purgedPreparedCount = 0

        if (!this.spokeSqlReady) {
            this.ensureSpoke3Tables()
        }
        if (this.spokeSqlReady) {
            let expiredKeys: string[] = []
            try {
                const rows = this.ctx.storage.sql
                    .exec(
                        `SELECT idempotency_key FROM focus_spoke_settlements WHERE status = 'PREPARED' AND updated_at <= ?`,
                        cutoffMs,
                    )
                    .toArray() as any[]
                expiredKeys = rows.map((row) => String(row.idempotency_key))
            } catch {
                expiredKeys = []
            }
            if (expiredKeys.length > 0) {
                this.ctx.storage.transactionSync(() => {
                    const sql = this.ctx.storage.sql
                    for (const key of expiredKeys) {
                        sql.exec(
                            `DELETE FROM focus_spoke_settlements WHERE idempotency_key = ? AND status = 'PREPARED'`,
                            key,
                        )
                    }
                })
                for (const key of expiredKeys) {
                    delete this.spokeModel.preparedIntents[key]
                }
                purgedPreparedCount = expiredKeys.length
            }
        }

        return jsonResponse({ ok: true, purgedPreparedCount, cutoffMs }, 200)
    }

    private rebuildActiveLocksFromTransactions(): void {
        this.activeLocks = {}
        for (const tx of Object.values(this.state.transactions)) {
            if (tx.status === 'PREPARED') {
                for (const actorId of tx.sortedActorIds) {
                    this.activeLocks[actorId] = tx.txId
                }
            }
        }
    }

    private async scheduleNextWatchdogAlarm(): Promise<void> {
        let earliest = Number.POSITIVE_INFINITY

        for (const [txId, tx] of Object.entries(this.state.transactions)) {
            if (tx.status === 'PREPARED') {
                const exp = this.state.leaseExpiries[txId]
                if (typeof exp === 'number' && exp < earliest) {
                    earliest = exp
                }
            }
        }

        if (
            this.state.meta &&
            this.state.meta.lifecycle === 'ACTIVE' &&
            this.state.meta.idleExpiresAt > 0 &&
            this.state.meta.idleExpiresAt < earliest
        ) {
            earliest = this.state.meta.idleExpiresAt
        }

        if (Number.isFinite(earliest)) {
            await this.ctx.storage.setAlarm(Math.max(Date.now() + 10, earliest))
        } else {
            await this.ctx.storage.deleteAlarm()
        }
    }

    /**
     * Task 7.7: Autonomous Durable Object Storage Alarm Lease Watchdog.
     * Aborts expired 2PC reservations and reaps idle expired scenes cleanly.
     */
    async alarm(): Promise<void> {
        const nowMs = Date.now()
        let mutated = false

        this.ctx.storage.transactionSync(() => {
            // 1. Reap abandoned PREPARED 2PC reservations past TTL
            for (const [txId, tx] of Object.entries(this.state.transactions)) {
                const exp = this.state.leaseExpiries[txId] ?? 0
                if (tx.status === 'PREPARED' && exp <= nowMs) {
                    tx.status = 'ABORTED'
                    tx.settledAt = nowMs
                    tx.abortReason = 'ALARM_LEASE_TIMEOUT'
                    for (const actorId of tx.sortedActorIds) {
                        if (this.activeLocks[actorId] === txId) {
                            delete this.activeLocks[actorId]
                        }
                    }
                    upsertLeaseRow(this.ctx.storage.sql, tx, exp, nowMs)
                    mutated = true
                }
            }

            // 2. Reap expired idle ACTIVE scene
            if (
                this.state.meta &&
                this.state.meta.lifecycle === 'ACTIVE' &&
                this.state.meta.idleExpiresAt > 0 &&
                this.state.meta.idleExpiresAt <= nowMs
            ) {
                this.state.meta.lifecycle = 'CLOSED'
                this.state.meta.fencingEpoch += 1
                this.state.meta.updatedAt = nowMs
                upsertSceneMetaRow(this.ctx.storage.sql, this.state.meta)
                mutated = true
            }
        })

        if (mutated) {
            await this.scheduleNextWatchdogAlarm()
        }
    }

    async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url)
        const path = url.pathname

        try {
            if (request.method === 'GET' && path === '/state') {
                return this.handleGetState(url)
            }
            if (request.method === 'POST' && path === '/genesis') {
                return await this.handleGenesis(request)
            }
            if (request.method === 'POST' && path === '/spatial/move') {
                return await this.handleSpatialMove(request)
            }
            if (request.method === 'POST' && path === '/spatial/los') {
                return await this.handleSpatialLos(request)
            }
            if (request.method === 'POST' && path === '/turn/commit') {
                return await this.handleCommitTurn(request)
            }
            if (request.method === 'POST' && path === '/tx/prepare') {
                return await this.handleTxPrepare(request)
            }
            if (request.method === 'POST' && path === '/tx/commit') {
                return await this.handleTxCommit(request)
            }
            if (request.method === 'POST' && path === '/tx/abort') {
                return await this.handleTxAbort(request)
            }
            if (request.method === 'POST' && path === '/teardown') {
                return await this.handleTeardown(request)
            }
            if (request.method === 'GET' && path === '/ws') {
                return this.handleWebSocketUpgrade(request)
            }
            if (request.method === 'POST' && path === '/horizon') {
                return await this.handleHorizonOverride(request)
            }
            if (request.method === 'POST' && path === '/registry/upsert') {
                return await this.handleRegistryUpsert(request)
            }
            if (request.method === 'POST' && path === '/registry/remove') {
                return await this.handleRegistryRemove(request)
            }
            if (request.method === 'GET' && path === '/registry/expired') {
                return this.handleRegistryExpired(url)
            }
            // ---- Spoke 3 Edge Gateway (Phase 8) ----
            if (request.method === 'GET' && path === '/spoke/health') {
                return this.handleSpokeHealth(request, url)
            }
            if (request.method === 'GET' && path === '/spoke/anchor') {
                return this.handleSpokeAnchor(request, url)
            }
            if (request.method === 'POST' && path === '/spoke/verify') {
                return await this.handleSpokeVerify(request)
            }
            if (request.method === 'POST' && path === '/spoke/prepare') {
                return await this.handleSpokePrepare(request)
            }
            if (request.method === 'POST' && path === '/spoke/commit') {
                return await this.handleSpokeCommit(request)
            }
            if (request.method === 'POST' && path === '/spoke/purge-scratch') {
                return await this.handleSpokePurgeScratch(request)
            }
            return jsonResponse({ ok: false, error: 'NOT_FOUND', path }, 404)
        } catch (err: any) {
            return jsonResponse(
                {
                    ok: false,
                    error: 'ARBITER_INTERNAL_ERROR',
                    detail: String(err?.message || 'unknown'),
                },
                500,
            )
        }
    }

    private handleGetState(url: URL): Response {
        const viewerActorId = url.searchParams.get('actorId')
        if (!this.state.meta) {
            return jsonResponse({ ok: true, initialized: false, meta: null })
        }

        if (viewerActorId) {
            const filtered = this.state.transcript
                .filter((entry) =>
                    entry.visibleToActorIds.includes(viewerActorId),
                )
                .map((entry) => entry.perceptionsByActor[viewerActorId])
                .filter(Boolean)

            return jsonResponse({
                ok: true,
                initialized: true,
                scope: 'ACTOR_VIEW',
                actorId: viewerActorId,
                sceneId: this.state.meta.sceneId,
                roomId: this.state.meta.roomId,
                lifecycle: this.state.meta.lifecycle,
                fencingEpoch: this.state.meta.fencingEpoch,
                snapshotHash: this.state.meta.snapshotHash,
                placement: this.state.placements[viewerActorId] || null,
                transcript: filtered,
            })
        }

        return jsonResponse({
            ok: true,
            initialized: true,
            scope: 'GM_ROOT',
            meta: this.state.meta,
            actorIds: Object.keys(this.state.actors).sort(),
            placements: this.state.placements,
            portalCount: Object.keys(this.state.portals).length,
            transcriptCount: this.state.transcript.length,
            activeLocks: { ...this.activeLocks },
        })
    }

    private async handleGenesis(request: Request): Promise<Response> {
        const body = (await request.json()) as any
        if (
            !body?.sceneId ||
            !body?.roomId ||
            !Array.isArray(body?.actors) ||
            !Array.isArray(body?.cells)
        ) {
            return jsonResponse(
                { ok: false, error: 'INVALID_GENESIS_PAYLOAD' },
                400,
            )
        }

        if (this.state.meta && this.state.meta.lifecycle === 'CLOSED') {
            return jsonResponse({ ok: false, error: 'SCENE_TOMBSTONED' }, 409)
        }

        const nowMs = Date.now()
        const idleTtlMs =
            typeof body.idleTtlMs === 'number' && body.idleTtlMs > 0
                ? Math.trunc(body.idleTtlMs)
                : DEFAULT_SCENE_IDLE_TTL_MS

        const cells: Record<number, HexCell> = {}
        for (const raw of body.cells) {
            const packedCell = packAxial(raw.q, raw.r)
            cells[packedCell] = {
                q: Math.trunc(raw.q),
                r: Math.trunc(raw.r),
                packedCell,
                traversalCost: Math.max(1, Math.trunc(raw.traversalCost ?? 1)),
                capacity: Math.max(1, Math.trunc(raw.capacity ?? 2)),
                passable: raw.passable !== false,
                opaque: Boolean(raw.opaque),
            }
        }

        const mysteries: Record<string, UnresolvedMysteryContract> =
            body.mysteries || {}

        const meta: HydratedSceneMeta = {
            schemaVersion: ARBITER_SCHEMA_VERSION,
            sceneId: String(body.sceneId),
            roomId: String(body.roomId),
            lifecycle: 'ACTIVE',
            snapshotHash: String(body.snapshotHash || 'unsealed'),
            fencingEpoch: 1,
            ambientCdB: Math.trunc(body.ambientCdB ?? 200),
            stepAcousticLossCdB: Math.max(
                1,
                Math.trunc(body.stepAcousticLossCdB ?? 60),
            ),
            turnCursor: 0,
            turnCount: 0,
            maxTurns: Math.max(1, Math.trunc(body.maxTurns ?? 40)),
            maxRetries: Math.min(
                3,
                Math.max(1, Math.trunc(body.maxRetries ?? 3)),
            ),
            idleExpiresAt: nowMs + idleTtlMs,
            cells,
            mysteries,
            updatedAt: nowMs,
        }

        const nextActors: Record<string, ActorDossier> = {}
        const nextPlacements: Record<string, ActorPlacement> = {}
        const nextBeliefs: Record<string, Record<string, BeliefRecord>> = {}
        const nextPortals: Record<string, PortalOccluder> = {}

        for (const item of body.actors) {
            const dossier: ActorDossier = item.dossier
            const q = Math.trunc(item.q ?? 0)
            const r = Math.trunc(item.r ?? 0)
            const facing = (((Math.trunc(item.facing ?? 0) % 6) + 6) %
                6) as FacingSector
            const placement: ActorPlacement = {
                actorId: dossier.actorId,
                roomId: meta.roomId,
                q,
                r,
                packedCell: packAxial(q, r),
                facing,
            }
            nextActors[dossier.actorId] = dossier
            nextPlacements[dossier.actorId] = placement
            nextBeliefs[dossier.actorId] = item.beliefs || {}
        }

        for (const p of body.portals || []) {
            const portal = p as PortalOccluder
            nextPortals[portal.edgeKey] = portal
        }

        // Task 7.6: Single coalesced synchronous SQLite transaction
        this.ctx.storage.transactionSync(() => {
            upsertSceneMetaRow(this.ctx.storage.sql, meta)
            for (const actorId of Object.keys(nextActors)) {
                upsertActorVectorRow(
                    this.ctx.storage.sql,
                    actorId,
                    nextActors[actorId],
                    nextPlacements[actorId],
                    nextBeliefs[actorId],
                    nowMs,
                )
            }
            for (const portal of Object.values(nextPortals)) {
                upsertPortalRow(this.ctx.storage.sql, portal, nowMs)
            }
        })

        this.state.meta = meta
        this.state.actors = nextActors
        this.state.placements = nextPlacements
        this.state.beliefs = nextBeliefs
        this.state.portals = nextPortals

        await this.scheduleNextWatchdogAlarm()

        return jsonResponse({
            ok: true,
            sceneId: meta.sceneId,
            roomId: meta.roomId,
            fencingEpoch: meta.fencingEpoch,
            actorCount: Object.keys(nextActors).length,
        })
    }

    /**
     * Task 7.5: Synchronous in-process hexmap move adjudication with crowding eviction.
     */
    private async handleSpatialMove(request: Request): Promise<Response> {
        if (!this.state.meta || this.state.meta.lifecycle !== 'ACTIVE') {
            return jsonResponse({ ok: false, error: 'SCENE_NOT_ACTIVE' }, 409)
        }

        const body = (await request.json()) as any
        const epochCheck = verifyFencingEpoch(
            this.state.meta.fencingEpoch,
            body.expectedEpoch,
        )
        if (!epochCheck.ok) {
            return jsonResponse(
                { ok: false, code: epochCheck.code, detail: epochCheck.detail },
                409,
            )
        }

        const actorId = String(body.actorId || '')
        const callStack: CallStackTrace = Array.isArray(body.callStack)
            ? body.callStack
            : []
        const stackCheck = verifyCallStackPure(callStack, actorId)
        if (!stackCheck.ok) {
            return jsonResponse(
                { ok: false, code: stackCheck.code, detail: stackCheck.detail },
                409,
            )
        }

        const room: RoomLattice | null = rebuildRoomLattice(this.state)
        if (!room || !this.state.placements[actorId]) {
            return jsonResponse({ ok: false, error: 'UNKNOWN_ACTOR' }, 404)
        }

        const actor = this.state.placements[actorId]
        const targetQ = Math.trunc(body.targetQ ?? actor.q)
        const targetR = Math.trunc(body.targetR ?? actor.r)
        const targetCell = packAxial(targetQ, targetR)
        const seed = String(
            body.seed ||
                `${this.state.meta.sceneId}:${this.state.meta.fencingEpoch}`,
        )

        // Vacate the mover so the eviction search can reuse the mover origin cell.
        room.occupancy[actor.packedCell] = (
            room.occupancy[actor.packedCell] || []
        ).filter((id) => id !== actorId)

        // Pure synchronous in-process pathfinding
        const pathRes = evaluatePathPure(
            room,
            actor.packedCell,
            targetCell,
            seed,
        )
        if (!pathRes.ok) {
            return jsonResponse({ ok: false, reason: pathRes.reason }, 400)
        }

        const cellObj = room.cells[targetCell]
        const occupants = (room.occupancy[targetCell] || []).filter(
            (id) => id !== actorId,
        )
        let displaced: { actorId: string; toCell: number } | null = null

        if (occupants.length >= cellObj.capacity) {
            const victimId = occupants[0]
            const disp = resolveDisplacement(room, targetCell, victimId, seed)
            if (!disp.ok) {
                return jsonResponse({ ok: false, reason: disp.reason }, 409)
            }
            const dest = unpackAxial(disp.destinationCell)
            this.state.placements[victimId] = {
                ...this.state.placements[victimId],
                q: dest.q,
                r: dest.r,
                packedCell: disp.destinationCell,
            }
            displaced = { actorId: victimId, toCell: disp.destinationCell }
        }

        const nowMs = Date.now()
        const updatedPlacement: ActorPlacement = {
            ...actor,
            q: targetQ,
            r: targetR,
            packedCell: targetCell,
            facing:
                body.facing !== undefined
                    ? ((((Math.trunc(body.facing) % 6) + 6) %
                          6) as FacingSector)
                    : actor.facing,
        }
        this.state.placements[actorId] = updatedPlacement
        this.state.meta.fencingEpoch += 1
        this.state.meta.updatedAt = nowMs

        // Coalesced single synchronous SQLite commit
        this.ctx.storage.transactionSync(() => {
            upsertSceneMetaRow(this.ctx.storage.sql, this.state.meta!)
            upsertActorVectorRow(
                this.ctx.storage.sql,
                actorId,
                this.state.actors[actorId],
                updatedPlacement,
                this.state.beliefs[actorId] || {},
                nowMs,
            )
            if (displaced) {
                upsertActorVectorRow(
                    this.ctx.storage.sql,
                    displaced.actorId,
                    this.state.actors[displaced.actorId],
                    this.state.placements[displaced.actorId],
                    this.state.beliefs[displaced.actorId] || {},
                    nowMs,
                )
            }
        })

        return jsonResponse({
            ok: true,
            placement: updatedPlacement,
            path: pathRes.path,
            costUnits: pathRes.costUnits,
            displaced,
            fencingEpoch: this.state.meta.fencingEpoch,
        })
    }

    private async handleSpatialLos(request: Request): Promise<Response> {
        const room = rebuildRoomLattice(this.state)
        if (!room) {
            return jsonResponse(
                { ok: false, error: 'SCENE_NOT_INITIALIZED' },
                404,
            )
        }
        const body = (await request.json()) as any
        const a = packAxial(body.aQ ?? 0, body.aR ?? 0)
        const b = packAxial(body.bQ ?? 0, body.bR ?? 0)
        const res = hasLineOfSight(room, a, b)
        return jsonResponse({ ok: true, ...res })
    }

    /**
     * In-process airlock linting + spatial witness sweep + observer percept transformation +
     * coalesced synchronous SQLite commit.
     */
    private async handleCommitTurn(request: Request): Promise<Response> {
        if (!this.state.meta || this.state.meta.lifecycle !== 'ACTIVE') {
            return jsonResponse({ ok: false, error: 'SCENE_NOT_ACTIVE' }, 409)
        }

        const body = (await request.json()) as any
        const epochCheck = verifyFencingEpoch(
            this.state.meta.fencingEpoch,
            body.expectedEpoch,
        )
        if (!epochCheck.ok) {
            return jsonResponse(
                { ok: false, code: epochCheck.code, detail: epochCheck.detail },
                409,
            )
        }

        const turn = body.turn as CharacterTurnEnvelope | undefined
        if (!turn || !turn.actorId || !this.state.actors[turn.actorId]) {
            return jsonResponse(
                { ok: false, error: 'INVALID_TURN_ENVELOPE' },
                400,
            )
        }

        const speakerDossier = this.state.actors[turn.actorId]
        const speakerBeliefs = this.state.beliefs[turn.actorId] || {}
        const compiled = compileActorContextPure({
            actor: speakerDossier,
            beliefs: speakerBeliefs,
            mysteries: this.state.meta.mysteries,
        })
        if (compiled.actorId !== turn.actorId) {
            return jsonResponse(
                { ok: false, error: 'ACTOR_CONTEXT_MISMATCH' },
                400,
            )
        }

        // 1. Synchronous in-process somatic and epistemic linting
        const somRes = lintSomaticTurnPure({
            turn,
            somatic: speakerDossier.somatic,
            candidateInventory:
                turn.candidateInventory ?? speakerDossier.inventory,
        })
        const leakRes = scanEpistemicLeakPure({
            turn,
            beliefs: speakerBeliefs,
            mysteries: this.state.meta.mysteries,
        })
        const violations = [...somRes.violations, ...leakRes.violations]
        if (violations.length > 0) {
            return jsonResponse(
                { ok: false, error: 'AIRLOCK_VIOLATION', violations },
                422,
            )
        }

        // 2. Synchronous in-process spatial witness sweep
        const room = rebuildRoomLattice(this.state)!
        const sourceHex = this.state.placements[turn.actorId].packedCell
        const rawPercepts = evaluateWitnessSweepPure(room, sourceHex, {
            sourceActorId: turn.actorId,
            vocalEnergyCdB: turn.vocalEnergyCdB,
        })

        // 3. Per-listener Observation-Transformation gating
        const perceptionsByActor: Record<string, TransformedObserverPercept> =
            {}
        const visibleToActorIds: string[] = [turn.actorId]

        for (const observerId of Object.keys(this.state.actors).sort()) {
            if (observerId === turn.actorId) continue
            const transformed = transformForObserverPure({
                turn,
                percepts: rawPercepts,
                observerId,
                observerSomatic: this.state.actors[observerId].somatic,
            })
            perceptionsByActor[observerId] = transformed
            if (transformed.acousticHeard || transformed.opticalSeen) {
                visibleToActorIds.push(observerId)
            }
        }
        visibleToActorIds.sort()

        const nowMs = Date.now()
        this.state.meta.fencingEpoch += 1
        this.state.meta.turnCount += 1
        this.state.meta.updatedAt = nowMs

        const entry: EpistemicTranscriptEntry = {
            seq: this.state.transcript.length + 1,
            turnId: turn.turnId,
            epoch: this.state.meta.fencingEpoch,
            speakerId: turn.actorId,
            gmTurn: turn,
            visibleToActorIds,
            perceptionsByActor,
            timestamp: nowMs,
        }
        this.state.transcript.push(entry)

        // Task 7.6: Coalesced synchronous SQLite commit (meta + 1 transcript row)
        this.ctx.storage.transactionSync(() => {
            upsertSceneMetaRow(this.ctx.storage.sql, this.state.meta!)
            insertTranscriptRow(this.ctx.storage.sql, entry)
        })

        // Task 9.3: Wake hibernated observer sockets with epistemic scrimming
        this.broadcastTurnEvent(entry)

        return jsonResponse({
            ok: true,
            entry,
            fencingEpoch: this.state.meta.fencingEpoch,
        })
    }

    /**
     * Task 9.3: Per-socket epistemic scrimming broadcaster.
     * GM_ROOT sockets receive the full dual-channel gmTurn (including
     * cameraParenthetical). ACTOR_VIEW sockets receive only airlock-cleared
     * TransformedObserverPercept payloads scoped to visibleToActorIds.
     * A closed socket never interrupts fan-out to remaining observers.
     * Zero timers are used so hibernated isolates incur $0.00 idle cost.
     */
    private broadcastTurnEvent(entry: EpistemicTranscriptEntry): void {
        let sockets: WebSocket[]
        try {
            sockets = this.ctx.getWebSockets()
        } catch {
            return
        }
        for (const ws of sockets) {
            let meta: ObserverSocketAttachment | null = null
            try {
                meta =
                    ws.deserializeAttachment() as ObserverSocketAttachment | null
            } catch {
                continue
            }
            if (!meta) {
                continue
            }
            meta.epoch = entry.epoch
            try {
                ws.serializeAttachment(meta)
            } catch {
                // ignore attachment refresh failures and continue to send
            }
            try {
                if (
                    meta.role === 'ACTOR_VIEW' &&
                    !entry.visibleToActorIds.includes(meta.viewerActorId)
                ) {
                    continue
                }

                let perceptionsByActor = entry.perceptionsByActor
                if (
                    meta.role === 'ACTOR_VIEW' &&
                    meta.viewerActorId === entry.speakerId
                ) {
                    perceptionsByActor = {
                        ...entry.perceptionsByActor,
                        [meta.viewerActorId]: {
                            observerId: meta.viewerActorId,
                            sourceActorId: entry.speakerId,
                            heardText: entry.gmTurn.spokenText,
                            seenActions: [],
                            microTells: [],
                            interlocutorPercept:
                                entry.gmTurn.interlocutorPercept,
                            acousticHeard: true,
                            opticalSeen: false,
                            acousticClarity: 'CLEAR',
                            visualQualityBp: 0,
                        },
                    }
                }

                const scrimmed = formatRoleScrimmedTurn({
                    role: meta.role,
                    sceneId: this.state.meta?.sceneId ?? DEFAULT_SPOKE_SCENE_ID,
                    observerId: meta.viewerActorId,
                    fencingEpoch: entry.epoch,
                    envelope: entry.gmTurn as unknown as CharacterTurnEnvelope,
                    perceptionsByActor,
                })

                const payload: Record<string, unknown> = {
                    type: 'scene.turn',
                    scope: meta.role,
                    seq: entry.seq,
                    ...(scrimmed as unknown as Record<string, unknown>),
                }
                if (meta.role === 'GM_ROOT') {
                    payload.gmTurn = entry.gmTurn
                }
                ws.send(JSON.stringify(payload))
            } catch {
                // closed client socket: skip without aborting broadcast
            }
        }
    }

    /**
     * Task 9.4: Hibernatable WebSocket upgrade handler.
     * Accepts sockets via ctx.acceptWebSocket with under-2KB attachments
     * so the isolate can hibernate between turns at zero idle cost.
     */
    private handleWebSocketUpgrade(request: Request): Response {
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
            return jsonResponse({ ok: false, error: 'UPGRADE_REQUIRED' }, 426)
        }
        const url = new URL(request.url)
        const rawRole = url.searchParams.get('role')
        const actorParam =
            url.searchParams.get('actorId') ||
            url.searchParams.get('viewerActorId') ||
            ''
        let role: ObserverSocketRole
        if (rawRole === 'GM_ROOT' || rawRole === 'ACTOR_VIEW') {
            role = rawRole
        } else if (!rawRole) {
            role = actorParam ? 'ACTOR_VIEW' : 'GM_ROOT'
        } else {
            return jsonResponse(
                { ok: false, error: 'INVALID_SOCKET_ROLE' },
                400,
            )
        }
        let viewerActorId = 'GM'
        if (role === 'ACTOR_VIEW') {
            if (!actorParam) {
                return jsonResponse(
                    { ok: false, error: 'MISSING_VIEWER_ACTOR_ID' },
                    400,
                )
            }
            viewerActorId = actorParam
        }
        const clientId =
            url.searchParams.get('clientId') || `client_${Date.now()}`
        const attachment: ObserverSocketAttachment = {
            clientId,
            role,
            viewerActorId,
            epoch: this.state.meta?.fencingEpoch ?? 0,
        }
        if (JSON.stringify(attachment).length >= MAX_WS_ATTACHMENT_BYTES) {
            return jsonResponse(
                { ok: false, error: 'ATTACHMENT_TOO_LARGE' },
                400,
            )
        }
        const pair = new WebSocketPair()
        const [client, server] = Object.values(pair)
        this.ctx.acceptWebSocket(server, [role, viewerActorId])
        server.serializeAttachment(attachment)
        return new Response(null, { status: 101, webSocket: client })
    }

    async webSocketMessage(
        ws: WebSocket,
        message: string | ArrayBuffer,
    ): Promise<void> {
        try {
            if (typeof message !== 'string') {
                return
            }
            const parsed = JSON.parse(message) as any
            if (parsed && parsed.type === 'ping') {
                ws.send(
                    JSON.stringify({
                        type: 'pong',
                        epoch: this.state.meta?.fencingEpoch ?? 0,
                    }),
                )
            }
        } catch {
            // ignore malformed frames without throwing
        }
    }

    async webSocketClose(
        ws: WebSocket,
        code: number,
        reason: string,
        _wasClean: boolean,
    ): Promise<void> {
        try {
            ws.close(code, reason)
        } catch {
            // socket already closed
        }
    }

    /**
     * Task 9.5: Showrunner horizon override with monotonic epoch fencing.
     * TOTAL_IGNORANCE zeroes proposition and confidence; all other horizons
     * store the clamped proposition with a bounded confidence default.
     */
    private async handleHorizonOverride(request: Request): Promise<Response> {
        if (!this.state.meta || this.state.meta.lifecycle !== 'ACTIVE') {
            return jsonResponse({ ok: false, error: 'SCENE_NOT_ACTIVE' }, 409)
        }
        let body: any
        try {
            body = await request.json()
        } catch {
            return jsonResponse({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
        }
        const epochCheck = verifyFencingEpoch(
            this.state.meta.fencingEpoch,
            body.expectedEpoch,
        )
        if (!epochCheck.ok) {
            return jsonResponse(
                { ok: false, code: epochCheck.code, detail: epochCheck.detail },
                409,
            )
        }
        const holderId = String(body.holderId || '')
        const topicId = String(body.topicId || '')
        if (!this.state.actors[holderId]) {
            return jsonResponse(
                { ok: false, error: 'UNKNOWN_ACTOR', actorId: holderId },
                404,
            )
        }
        const horizon = body.horizon as EpistemicHorizonEnum
        if (!Object.values(EpistemicHorizonEnum).includes(horizon)) {
            return jsonResponse({ ok: false, error: 'INVALID_HORIZON' }, 400)
        }
        const nowMs = Date.now()
        const existing = (this.state.beliefs[holderId] || {})[topicId]
        if (horizon === EpistemicHorizonEnum.TOTAL_IGNORANCE) {
            this.state.beliefs[holderId] = this.state.beliefs[holderId] || {}
            this.state.beliefs[holderId][topicId] = {
                holderId,
                topicId,
                proposition: '',
                horizon,
                confidenceBp: 0,
                sourceEventId:
                    existing?.sourceEventId || `evt_horizon_${nowMs}`,
                contributingEventIds: [],
                sourceType: 'SHOWRUNNER_OVERRIDE',
                hopCount: 0,
            }
        } else {
            const defaultConfidence =
                horizon === EpistemicHorizonEnum.FACTUAL_WITNESS ? 10000 : 5000
            const rawConfidence =
                typeof body.confidenceBp === 'number'
                    ? Math.trunc(body.confidenceBp)
                    : typeof existing?.confidenceBp === 'number'
                      ? existing.confidenceBp
                      : defaultConfidence
            const confidenceBp = Math.max(0, Math.min(10000, rawConfidence))
            this.state.beliefs[holderId] = this.state.beliefs[holderId] || {}
            this.state.beliefs[holderId][topicId] = {
                holderId,
                topicId,
                proposition:
                    typeof body.proposition === 'string'
                        ? body.proposition
                        : existing?.proposition || '',
                horizon,
                confidenceBp,
                sourceEventId:
                    existing?.sourceEventId || `evt_horizon_${nowMs}`,
                contributingEventIds: existing?.contributingEventIds || [],
                sourceType: 'SHOWRUNNER_OVERRIDE',
                hopCount: existing?.hopCount ?? 0,
            }
        }
        this.state.meta.fencingEpoch += 1
        this.state.meta.updatedAt = nowMs
        this.ctx.storage.transactionSync(() => {
            upsertSceneMetaRow(this.ctx.storage.sql, this.state.meta!)
            upsertActorVectorRow(
                this.ctx.storage.sql,
                holderId,
                this.state.actors[holderId],
                this.state.placements[holderId],
                this.state.beliefs[holderId],
                nowMs,
            )
        })
        return jsonResponse({
            ok: true,
            holderId,
            topicId,
            horizon,
            fencingEpoch: this.state.meta.fencingEpoch,
        })
    }

    private ensureSceneRegistryTable(): void {
        this.ctx.storage.sql.exec(SCENE_REGISTRY_DDL)
    }

    /**
     * Task 9.6: Lightweight reaper registry upsert on the singleton
     * __SCENE_REGISTRY__ instance so the daily cron can discover TTLs
     * without scanning unknown Durable Object IDs.
     */
    private async handleRegistryUpsert(request: Request): Promise<Response> {
        this.ensureSceneRegistryTable()
        let body: any
        try {
            body = await request.json()
        } catch {
            return jsonResponse({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
        }
        const sceneId = String(body.sceneId || '')
        if (!sceneId) {
            return jsonResponse(
                { ok: false, error: 'INVALID_REGISTRY_PAYLOAD' },
                400,
            )
        }
        const actorIds = Array.isArray(body.actorIds)
            ? body.actorIds.map((id: unknown) => String(id))
            : []
        const expiresAt =
            typeof body.expiresAt === 'number' && body.expiresAt > 0
                ? Math.trunc(body.expiresAt)
                : Date.now() + DEFAULT_SCENE_IDLE_TTL_MS
        const nowMs = Date.now()
        this.ctx.storage.transactionSync(() => {
            this.ctx.storage.sql.exec(
                `INSERT INTO scene_registry (scene_id, actor_ids_json, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(scene_id) DO UPDATE SET actor_ids_json = excluded.actor_ids_json, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
                sceneId,
                JSON.stringify(actorIds),
                expiresAt,
                nowMs,
            )
        })
        return jsonResponse({ ok: true, sceneId, expiresAt })
    }

    private async handleRegistryRemove(request: Request): Promise<Response> {
        this.ensureSceneRegistryTable()
        let body: any
        try {
            body = await request.json()
        } catch {
            return jsonResponse({ ok: false, error: 'INVALID_JSON_BODY' }, 400)
        }
        const sceneId = String(body.sceneId || '')
        if (!sceneId) {
            return jsonResponse(
                { ok: false, error: 'INVALID_REGISTRY_PAYLOAD' },
                400,
            )
        }
        this.ctx.storage.transactionSync(() => {
            this.ctx.storage.sql.exec(
                `DELETE FROM scene_registry WHERE scene_id = ?`,
                sceneId,
            )
        })
        return jsonResponse({ ok: true, sceneId })
    }

    private handleRegistryExpired(url: URL): Response {
        this.ensureSceneRegistryTable()
        const rawNow = Number(url.searchParams.get('nowMs'))
        const nowMs = Number.isFinite(rawNow) ? Math.trunc(rawNow) : Date.now()
        const rows = this.ctx.storage.sql
            .exec(
                `SELECT scene_id, actor_ids_json, expires_at FROM scene_registry WHERE expires_at <= ? ORDER BY expires_at ASC`,
                nowMs,
            )
            .toArray() as any[]
        return jsonResponse({
            ok: true,
            now: nowMs,
            expired: rows.map((row) => ({
                sceneId: String(row.scene_id),
                actorIds: JSON.parse(String(row.actor_ids_json || '[]')),
                expiresAt: Number(row.expires_at),
            })),
        })
    }

    private async handleTxPrepare(request: Request): Promise<Response> {
        if (!this.state.meta || this.state.meta.lifecycle !== 'ACTIVE') {
            return jsonResponse({ ok: false, error: 'SCENE_NOT_ACTIVE' }, 409)
        }

        const body = (await request.json()) as any
        const epochCheck = verifyFencingEpoch(
            this.state.meta.fencingEpoch,
            body.expectedEpoch,
        )
        if (!epochCheck.ok) {
            return jsonResponse(
                { ok: false, code: epochCheck.code, detail: epochCheck.detail },
                409,
            )
        }

        const txId = String(body.txId || '')
        const sortedActorIds = sortLockOrder(
            Array.isArray(body.actorIds) ? body.actorIds : [],
        )
        if (!txId || sortedActorIds.length === 0) {
            return jsonResponse({ ok: false, error: 'INVALID_TX_PREPARE' }, 400)
        }

        for (const actorId of sortedActorIds) {
            if (!this.state.actors[actorId]) {
                return jsonResponse(
                    { ok: false, error: 'UNKNOWN_ACTOR', actorId },
                    404,
                )
            }
            if (
                this.activeLocks[actorId] &&
                this.activeLocks[actorId] !== txId
            ) {
                return jsonResponse(
                    {
                        ok: false,
                        error: 'LOCK_CONTENTION',
                        actorId,
                        holder: this.activeLocks[actorId],
                    },
                    409,
                )
            }
        }

        const nowMs = Date.now()
        const ttlMs =
            typeof body.ttlMs === 'number' && body.ttlMs > 0
                ? Math.trunc(body.ttlMs)
                : DEFAULT_LEASE_TTL_MS
        const expiresAt = nowMs + ttlMs

        const tx: TwoPhaseTx = {
            txId,
            sceneId: this.state.meta.sceneId,
            sortedActorIds,
            expectedEpoch: this.state.meta.fencingEpoch,
            intentKind: String(body.intentKind || 'SHARED_INTENT'),
            payload: body.payload || {},
            status: 'PREPARED',
            preparedAt: nowMs,
            settledAt: null,
        }

        this.ctx.storage.transactionSync(() => {
            upsertLeaseRow(this.ctx.storage.sql, tx, expiresAt, nowMs)
        })

        this.state.transactions[txId] = tx
        this.state.leaseExpiries[txId] = expiresAt
        for (const actorId of sortedActorIds) {
            this.activeLocks[actorId] = txId
        }

        await this.scheduleNextWatchdogAlarm()
        return jsonResponse({ ok: true, tx, expiresAt })
    }

    private async handleTxCommit(request: Request): Promise<Response> {
        if (!this.state.meta || this.state.meta.lifecycle !== 'ACTIVE') {
            return jsonResponse({ ok: false, error: 'SCENE_NOT_ACTIVE' }, 409)
        }
        const body = (await request.json()) as any
        const tx = this.state.transactions[String(body.txId || '')]
        if (!tx || tx.status !== 'PREPARED') {
            return jsonResponse({ ok: false, error: 'TX_NOT_PREPARED' }, 409)
        }

        const epochCheck = verifyFencingEpoch(
            this.state.meta.fencingEpoch,
            tx.expectedEpoch,
        )
        if (!epochCheck.ok) {
            return jsonResponse(
                { ok: false, code: epochCheck.code, detail: epochCheck.detail },
                409,
            )
        }

        const nowMs = Date.now()
        tx.status = 'COMMITTED'
        tx.settledAt = nowMs
        this.state.meta.fencingEpoch += 1
        this.state.meta.updatedAt = nowMs

        this.ctx.storage.transactionSync(() => {
            upsertSceneMetaRow(this.ctx.storage.sql, this.state.meta!)
            upsertLeaseRow(
                this.ctx.storage.sql,
                tx,
                this.state.leaseExpiries[tx.txId] ?? nowMs,
                nowMs,
            )
        })

        for (const actorId of tx.sortedActorIds) {
            if (this.activeLocks[actorId] === tx.txId) {
                delete this.activeLocks[actorId]
            }
        }

        await this.scheduleNextWatchdogAlarm()
        return jsonResponse({
            ok: true,
            tx,
            fencingEpoch: this.state.meta.fencingEpoch,
        })
    }

    private async handleTxAbort(request: Request): Promise<Response> {
        const body = (await request.json()) as any
        const tx = this.state.transactions[String(body.txId || '')]
        if (!tx) {
            return jsonResponse({ ok: false, error: 'TX_NOT_FOUND' }, 404)
        }

        const nowMs = Date.now()
        tx.status = 'ABORTED'
        tx.settledAt = nowMs
        tx.abortReason = String(body.reason || 'EXPLICIT_ABORT')

        this.ctx.storage.transactionSync(() => {
            upsertLeaseRow(
                this.ctx.storage.sql,
                tx,
                this.state.leaseExpiries[tx.txId] ?? nowMs,
                nowMs,
            )
        })

        for (const actorId of tx.sortedActorIds) {
            if (this.activeLocks[actorId] === tx.txId) {
                delete this.activeLocks[actorId]
            }
        }

        await this.scheduleNextWatchdogAlarm()
        return jsonResponse({ ok: true, tx })
    }

    private async handleTeardown(request: Request): Promise<Response> {
        const body = (await request.json().catch(() => ({}))) as any
        const wipeStorage = body?.wipeStorage === true
        const nowMs = Date.now()

        await this.ctx.storage.deleteAlarm()

        if (wipeStorage) {
            await this.ctx.storage.deleteAll()
            this.state = {
                meta: null,
                actors: {},
                placements: {},
                beliefs: {},
                portals: {},
                transcript: [],
                transactions: {},
                leaseExpiries: {},
            }
            this.activeLocks = {}
            this.spokeModel = createEmptySpokeModel()
            this.spokeSqlReady = false
            this.ensureSpoke3Tables()
            return jsonResponse({ ok: true, wiped: true })
        }

        if (this.state.meta) {
            this.state.meta.lifecycle = 'CLOSED'
            this.state.meta.fencingEpoch += 1
            this.state.meta.updatedAt = nowMs
            this.ctx.storage.transactionSync(() => {
                upsertSceneMetaRow(this.ctx.storage.sql, this.state.meta!)
            })
        }
        this.activeLocks = {}

        return jsonResponse({
            ok: true,
            wiped: false,
            lifecycle: this.state.meta?.lifecycle ?? 'CLOSED',
            fencingEpoch: this.state.meta?.fencingEpoch ?? 0,
        })
    }
}
