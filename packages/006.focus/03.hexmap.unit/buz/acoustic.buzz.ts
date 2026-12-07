import type { HexmapModel } from '../hexmap.model.js'
import type HexmapBit from '../fce/hexmap.bit.js'
import type State from '../../99.core/state.js'
import type { PackedAxialCell, RoomLattice } from '../fce/hexmap.interface.js'
import type { PerceptCandidate } from '../fce/percept.interface.js'
import {
    AXIAL_DIRECTIONS,
    DEFAULT_WORK_ENVELOPE_LIMIT,
    hasLineOfSight,
    hexDistancePacked,
    packAxial,
    packEdgeKeyString,
    resolveFacingCone,
    unpackAxial,
} from './geometry.buzz.js'

export interface WitnessSweepPayload {
    roomId: string
    sourceActorId?: string
    sourceHex?: PackedAxialCell
    sourceQ?: number
    sourceR?: number
    /** Vocal or Foley energy at the source hex in centi-decibels (cdB). */
    vocalEnergyCdB?: number
    /** Broad-phase optical perception radius in hexes (default 15). */
    maxOpticalRadius?: number
    /** Work budget ceiling for acoustic wavefront expansion. */
    workEnvelopeLimit?: number
}

/**
 * Propagates an acoustic wavefront in centi-decibels (cdB) from sourceHex across all hexes
 * in the room, applying per-step distance loss and portal/wall acoustic damping.
 * Closed/locked doors and walls attenuate sound rather than silently blocking it unless
 * signal drops to or below the room ambientCdB floor.
 */
export const propagateAcousticWavefront = (
    room: RoomLattice,
    sourceHex: PackedAxialCell,
    initialSignalCdB: number,
    workEnvelopeLimit: number = DEFAULT_WORK_ENVELOPE_LIMIT,
): Map<PackedAxialCell, number> => {
    const received = new Map<PackedAxialCell, number>()
    if (initialSignalCdB <= room.ambientCdB || !room.cells[sourceHex]) {
        return received
    }

    received.set(sourceHex, Math.trunc(initialSignalCdB))
    const queue: Array<{ cell: PackedAxialCell; signal: number }> = [
        { cell: sourceHex, signal: Math.trunc(initialSignalCdB) },
    ]
    let expanded = 0

    while (queue.length > 0) {
        // Expand strongest signal first (max-signal Dijkstra)
        queue.sort((a, b) => b.signal - a.signal || a.cell - b.cell)
        const current = queue.shift()!
        const best = received.get(current.cell) ?? -Infinity
        if (current.signal < best) continue

        expanded += 1
        if (expanded > workEnvelopeLimit) break

        const { q, r } = unpackAxial(current.cell)
        for (const d of AXIAL_DIRECTIONS) {
            const nextCell = packAxial(q + d.q, r + d.r)
            if (!room.cells[nextCell]) continue

            const portal =
                room.portals[packEdgeKeyString(current.cell, nextCell)]
            let damping = Math.max(1, room.stepAcousticLossCdB)
            if (portal) {
                damping +=
                    portal.solidWall || portal.state !== 'OPEN'
                        ? portal.closedAcousticDampingCdB
                        : portal.openAcousticDampingCdB
            }

            const nextSignal = current.signal - damping
            if (nextSignal <= room.ambientCdB) continue

            const prev = received.get(nextCell) ?? -Infinity
            if (nextSignal > prev) {
                received.set(nextCell, nextSignal)
                queue.push({ cell: nextCell, signal: nextSignal })
            }
        }
    }

    return received
}

/**
 * Pure synchronous witness sweep returning objective PerceptCandidate receipts
 * for every other actor in the room without mutating beliefs.
 */
export const evaluateWitnessSweepPure = (
    room: RoomLattice,
    sourceHex: PackedAxialCell,
    options: {
        sourceActorId?: string
        vocalEnergyCdB?: number
        maxOpticalRadius?: number
        workEnvelopeLimit?: number
    } = {},
): PerceptCandidate[] => {
    const percepts: PerceptCandidate[] = []
    const maxOpticalRadius = options.maxOpticalRadius ?? 15
    const vocalEnergyCdB = Math.max(0, Math.trunc(options.vocalEnergyCdB ?? 0))
    const acousticMap =
        vocalEnergyCdB > room.ambientCdB
            ? propagateAcousticWavefront(
                  room,
                  sourceHex,
                  vocalEnergyCdB,
                  options.workEnvelopeLimit ?? DEFAULT_WORK_ENVELOPE_LIMIT,
              )
            : new Map<PackedAxialCell, number>()

    const sortedActorIds = Object.keys(room.actors).sort()
    for (const observerId of sortedActorIds) {
        if (options.sourceActorId && observerId === options.sourceActorId)
            continue
        const observer = room.actors[observerId]
        const dist = hexDistancePacked(observer.packedCell, sourceHex)
        const cone = resolveFacingCone(
            observer.packedCell,
            observer.facing,
            sourceHex,
        )

        // 1. Optical percept check (broad-phase axial distance + LoS + facing cone)
        if (dist <= maxOpticalRadius && cone.facingConeBp > 0) {
            const los = hasLineOfSight(room, observer.packedCell, sourceHex)
            if (los.clear) {
                percepts.push({
                    roomId: room.roomId,
                    observerId,
                    ...(options.sourceActorId
                        ? { sourceActorId: options.sourceActorId }
                        : {}),
                    channel: 'OPTICAL',
                    sourceHex,
                    targetHex: observer.packedCell,
                    hexDistance: dist,
                    signalCdB: 0,
                    ambientCdB: room.ambientCdB,
                    relativeSector: cone.relativeSector,
                    facingConeBp: cone.facingConeBp,
                    observerFacing: observer.facing,
                })
            }
        }

        // 2. Acoustic percept check (centibel wavefront clears ambient noise floor)
        const acousticSignal = acousticMap.get(observer.packedCell)
        if (acousticSignal !== undefined && acousticSignal > room.ambientCdB) {
            percepts.push({
                roomId: room.roomId,
                observerId,
                ...(options.sourceActorId
                    ? { sourceActorId: options.sourceActorId }
                    : {}),
                channel: 'ACOUSTIC',
                sourceHex,
                targetHex: observer.packedCell,
                hexDistance: dist,
                signalCdB: acousticSignal,
                ambientCdB: room.ambientCdB,
                relativeSector: cone.relativeSector,
                facingConeBp: cone.facingConeBp,
                observerFacing: observer.facing,
            })
        }
    }

    return percepts
}

export const evaluateWitnessSweep = (
    cpy: HexmapModel,
    bal: HexmapBit,
    _ste?: State,
) => {
    const payload = bal?.dat as WitnessSweepPayload | undefined
    const room = payload?.roomId ? cpy.rooms[payload.roomId] : undefined

    if (!payload || !room) {
        if (bal?.slv != null) {
            bal.slv({
                hexBit: {
                    idx: 'evaluate-witness-sweep-err',
                    dat: { ok: false, error: 'UNKNOWN_ROOM', percepts: [] },
                },
            })
        }
        return cpy
    }

    let sourceHex = payload.sourceHex
    if (sourceHex === undefined) {
        if (payload.sourceActorId && room.actors[payload.sourceActorId]) {
            sourceHex = room.actors[payload.sourceActorId].packedCell
        } else {
            sourceHex = packAxial(payload.sourceQ ?? 0, payload.sourceR ?? 0)
        }
    }

    const percepts = evaluateWitnessSweepPure(room, sourceHex, {
        sourceActorId: payload.sourceActorId,
        vocalEnergyCdB: payload.vocalEnergyCdB,
        maxOpticalRadius: payload.maxOpticalRadius,
        workEnvelopeLimit: payload.workEnvelopeLimit ?? cpy.workEnvelopeLimit,
    })

    if (bal?.slv != null) {
        bal.slv({
            hexBit: {
                idx: 'evaluate-witness-sweep',
                dat: { ok: true, roomId: room.roomId, sourceHex, percepts },
                lst: percepts,
            },
        })
    }
    return cpy
}
