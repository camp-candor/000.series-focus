import type { ActorDossier } from '@camp_candor/006.focus/hunt'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from '@camp_candor/006.focus/hunt'
import type {
    ActorPlacement,
    HexCell,
    PortalOccluder,
    RoomLattice,
} from '@camp_candor/006.focus/hunt'
import type {
    EpistemicTranscriptEntry,
    SceneLifecycleState,
    TwoPhaseTx,
} from '@camp_candor/006.focus/hunt'

export const ARBITER_SCHEMA_VERSION = 1

export const ARBITER_DDL_STATEMENTS: readonly string[] = [
    `CREATE TABLE IF NOT EXISTS scene_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        schema_version INTEGER NOT NULL,
        scene_id TEXT NOT NULL,
        room_id TEXT NOT NULL,
        lifecycle TEXT NOT NULL,
        snapshot_hash TEXT NOT NULL,
        fencing_epoch INTEGER NOT NULL,
        ambient_cdb INTEGER NOT NULL,
        step_acoustic_loss_cdb INTEGER NOT NULL,
        turn_cursor INTEGER NOT NULL,
        turn_count INTEGER NOT NULL,
        max_turns INTEGER NOT NULL,
        max_retries INTEGER NOT NULL,
        idle_expires_at INTEGER NOT NULL,
        cells_json TEXT NOT NULL,
        mysteries_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS actor_vectors (
        actor_id TEXT PRIMARY KEY,
        dossier_json TEXT NOT NULL,
        placement_json TEXT NOT NULL,
        beliefs_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS hex_portals (
        edge_key TEXT PRIMARY KEY,
        portal_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS epistemic_transcript (
        seq INTEGER PRIMARY KEY,
        turn_id TEXT NOT NULL,
        epoch INTEGER NOT NULL,
        speaker_id TEXT NOT NULL,
        visible_to_json TEXT NOT NULL,
        entry_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS active_leases (
        tx_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        tx_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )`,
]

export interface HydratedSceneMeta {
    schemaVersion: number
    sceneId: string
    roomId: string
    lifecycle: SceneLifecycleState
    snapshotHash: string
    fencingEpoch: number
    ambientCdB: number
    stepAcousticLossCdB: number
    turnCursor: number
    turnCount: number
    maxTurns: number
    maxRetries: number
    idleExpiresAt: number
    cells: Record<number, HexCell>
    mysteries: Record<string, UnresolvedMysteryContract>
    updatedAt: number
}

export interface HydratedArbiterState {
    meta: HydratedSceneMeta | null
    actors: Record<string, ActorDossier>
    placements: Record<string, ActorPlacement>
    beliefs: Record<string, Record<string, BeliefRecord>>
    portals: Record<string, PortalOccluder>
    transcript: EpistemicTranscriptEntry[]
    transactions: Record<string, TwoPhaseTx>
    leaseExpiries: Record<string, number>
}

export const bootstrapArbiterSchema = (sql: SqlStorage): void => {
    for (const stmt of ARBITER_DDL_STATEMENTS) {
        sql.exec(stmt)
    }
}

export const hydrateArbiterStateFromSql = (
    sql: SqlStorage,
): HydratedArbiterState => {
    const metaRows = sql
        .exec('SELECT * FROM scene_meta WHERE id = 1')
        .toArray() as any[]
    let meta: HydratedSceneMeta | null = null

    if (metaRows.length > 0) {
        const row = metaRows[0]
        meta = {
            schemaVersion: Number(row.schema_version),
            sceneId: String(row.scene_id),
            roomId: String(row.room_id),
            lifecycle: String(row.lifecycle) as SceneLifecycleState,
            snapshotHash: String(row.snapshot_hash),
            fencingEpoch: Number(row.fencing_epoch),
            ambientCdB: Number(row.ambient_cdb),
            stepAcousticLossCdB: Number(row.step_acoustic_loss_cdb),
            turnCursor: Number(row.turn_cursor),
            turnCount: Number(row.turn_count),
            maxTurns: Number(row.max_turns),
            maxRetries: Number(row.max_retries),
            idleExpiresAt: Number(row.idle_expires_at),
            cells: JSON.parse(String(row.cells_json || '{}')),
            mysteries: JSON.parse(String(row.mysteries_json || '{}')),
            updatedAt: Number(row.updated_at),
        }
    }

    const actors: Record<string, ActorDossier> = {}
    const placements: Record<string, ActorPlacement> = {}
    const beliefs: Record<string, Record<string, BeliefRecord>> = {}

    const actorRows = sql
        .exec('SELECT * FROM actor_vectors ORDER BY actor_id ASC')
        .toArray() as any[]
    for (const row of actorRows) {
        const actorId = String(row.actor_id)
        actors[actorId] = JSON.parse(String(row.dossier_json))
        placements[actorId] = JSON.parse(String(row.placement_json))
        beliefs[actorId] = JSON.parse(String(row.beliefs_json || '{}'))
    }

    const portals: Record<string, PortalOccluder> = {}
    const portalRows = sql
        .exec('SELECT * FROM hex_portals ORDER BY edge_key ASC')
        .toArray() as any[]
    for (const row of portalRows) {
        portals[String(row.edge_key)] = JSON.parse(String(row.portal_json))
    }

    const transcript: EpistemicTranscriptEntry[] = []
    const txRows = sql
        .exec('SELECT entry_json FROM epistemic_transcript ORDER BY seq ASC')
        .toArray() as any[]
    for (const row of txRows) {
        transcript.push(JSON.parse(String(row.entry_json)))
    }

    const transactions: Record<string, TwoPhaseTx> = {}
    const leaseExpiries: Record<string, number> = {}
    const leaseRows = sql.exec('SELECT * FROM active_leases').toArray() as any[]
    for (const row of leaseRows) {
        const txId = String(row.tx_id)
        transactions[txId] = JSON.parse(String(row.tx_json))
        leaseExpiries[txId] = Number(row.expires_at)
    }

    return {
        meta,
        actors,
        placements,
        beliefs,
        portals,
        transcript,
        transactions,
        leaseExpiries,
    }
}

export const rebuildRoomLattice = (
    state: HydratedArbiterState,
): RoomLattice | null => {
    if (!state.meta) return null
    const occupancy: Record<number, string[]> = {}
    for (const placement of Object.values(state.placements)) {
        const list = occupancy[placement.packedCell] || []
        list.push(placement.actorId)
        list.sort()
        occupancy[placement.packedCell] = list
    }

    return {
        roomId: state.meta.roomId,
        ambientCdB: state.meta.ambientCdB,
        stepAcousticLossCdB: state.meta.stepAcousticLossCdB,
        cells: state.meta.cells,
        portals: state.portals,
        occupancy,
        actors: state.placements,
    }
}

export const upsertSceneMetaRow = (
    sql: SqlStorage,
    meta: HydratedSceneMeta,
): void => {
    sql.exec(
        `INSERT INTO scene_meta (
            id, schema_version, scene_id, room_id, lifecycle, snapshot_hash, fencing_epoch,
            ambient_cdb, step_acoustic_loss_cdb, turn_cursor, turn_count, max_turns, max_retries,
            idle_expires_at, cells_json, mysteries_json, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            schema_version = excluded.schema_version,
            scene_id = excluded.scene_id,
            room_id = excluded.room_id,
            lifecycle = excluded.lifecycle,
            snapshot_hash = excluded.snapshot_hash,
            fencing_epoch = excluded.fencing_epoch,
            ambient_cdb = excluded.ambient_cdb,
            step_acoustic_loss_cdb = excluded.step_acoustic_loss_cdb,
            turn_cursor = excluded.turn_cursor,
            turn_count = excluded.turn_count,
            max_turns = excluded.max_turns,
            max_retries = excluded.max_retries,
            idle_expires_at = excluded.idle_expires_at,
            cells_json = excluded.cells_json,
            mysteries_json = excluded.mysteries_json,
            updated_at = excluded.updated_at`,
        meta.schemaVersion,
        meta.sceneId,
        meta.roomId,
        meta.lifecycle,
        meta.snapshotHash,
        meta.fencingEpoch,
        meta.ambientCdB,
        meta.stepAcousticLossCdB,
        meta.turnCursor,
        meta.turnCount,
        meta.maxTurns,
        meta.maxRetries,
        meta.idleExpiresAt,
        JSON.stringify(meta.cells),
        JSON.stringify(meta.mysteries),
        meta.updatedAt,
    )
}

export const upsertActorVectorRow = (
    sql: SqlStorage,
    actorId: string,
    dossier: ActorDossier,
    placement: ActorPlacement,
    beliefs: Record<string, BeliefRecord>,
    nowMs: number,
): void => {
    sql.exec(
        `INSERT INTO actor_vectors (actor_id, dossier_json, placement_json, beliefs_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(actor_id) DO UPDATE SET
            dossier_json = excluded.dossier_json,
            placement_json = excluded.placement_json,
            beliefs_json = excluded.beliefs_json,
            updated_at = excluded.updated_at`,
        actorId,
        JSON.stringify(dossier),
        JSON.stringify(placement),
        JSON.stringify(beliefs),
        nowMs,
    )
}

export const upsertPortalRow = (
    sql: SqlStorage,
    portal: PortalOccluder,
    nowMs: number,
): void => {
    sql.exec(
        `INSERT INTO hex_portals (edge_key, portal_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(edge_key) DO UPDATE SET
            portal_json = excluded.portal_json,
            updated_at = excluded.updated_at`,
        portal.edgeKey,
        JSON.stringify(portal),
        nowMs,
    )
}

export const insertTranscriptRow = (
    sql: SqlStorage,
    entry: EpistemicTranscriptEntry,
): void => {
    sql.exec(
        `INSERT INTO epistemic_transcript (
            seq, turn_id, epoch, speaker_id, visible_to_json, entry_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        entry.seq,
        entry.turnId,
        entry.epoch,
        entry.speakerId,
        JSON.stringify(entry.visibleToActorIds),
        JSON.stringify(entry),
        entry.timestamp,
    )
}

export const upsertLeaseRow = (
    sql: SqlStorage,
    tx: TwoPhaseTx,
    expiresAt: number,
    nowMs: number,
): void => {
    sql.exec(
        `INSERT INTO active_leases (tx_id, status, expires_at, tx_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(tx_id) DO UPDATE SET
            status = excluded.status,
            expires_at = excluded.expires_at,
            tx_json = excluded.tx_json,
            updated_at = excluded.updated_at`,
        tx.txId,
        tx.status,
        expiresAt,
        JSON.stringify(tx),
        nowMs,
    )
}
