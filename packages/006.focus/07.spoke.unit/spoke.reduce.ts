import * as Act from './spoke.action.js'
import { SpokeModel } from './spoke.model.js'
import * as Buzz from './spoke.buzzer.js'
import type State from '../99.core/state.js'

const cloneSpokeModel = (src: SpokeModel): SpokeModel => {
    const next = new SpokeModel()
    Object.assign(next, src)
    next.preparedIntents = { ...src.preparedIntents }
    next.committedReceipts = { ...src.committedReceipts }
    next.committedOrder = [...src.committedOrder]
    next.quarantinedSparks = [...src.quarantinedSparks]
    return next
}

const commit = (target: SpokeModel, next: SpokeModel): SpokeModel => {
    Object.assign(target, next)
    return next
}

export function reducer(
    model: SpokeModel = new SpokeModel(),
    act: Act.Actions,
    state?: State,
) {
    switch (act.type) {
        case Act.INIT_SPOKE:
            return commit(
                model,
                Buzz.initSpoke(cloneSpokeModel(model), act.bale, state),
            )

        case Act.VALIDATE_INGRESS_SPOKE:
            return commit(
                model,
                Buzz.validateIngressSpoke(
                    cloneSpokeModel(model),
                    act.bale,
                    state,
                ),
            )

        case Act.HEALTH_SPOKE:
            return commit(
                model,
                Buzz.healthSpoke(cloneSpokeModel(model), act.bale, state),
            )

        case Act.ANCHOR_SPOKE:
            return commit(
                model,
                Buzz.anchorSpoke(cloneSpokeModel(model), act.bale, state),
            )

        case Act.VERIFY_PROVENANCE_SPOKE:
            return commit(
                model,
                Buzz.verifyProvenanceSpoke(
                    cloneSpokeModel(model),
                    act.bale,
                    state,
                ),
            )

        case Act.SCRIM_TURN_SPOKE:
            return commit(
                model,
                Buzz.scrimTurnSpoke(cloneSpokeModel(model), act.bale, state),
            )

        case Act.TOGGLE_SPOKE:
            return commit(
                model,
                Buzz.toggleSpoke(cloneSpokeModel(model), act.bale, state),
            )

        case Act.PREPARE_SPOKE_SETTLEMENT:
            return commit(
                model,
                Buzz.prepareSpokeSettlement(
                    cloneSpokeModel(model),
                    act.bale,
                    state,
                ),
            )

        case Act.COMMIT_SPOKE_SETTLEMENT:
            return commit(
                model,
                Buzz.commitSpokeSettlement(
                    cloneSpokeModel(model),
                    act.bale,
                    state,
                ),
            )

        case Act.LIST_SPOKE_SETTLEMENTS:
            return commit(
                model,
                Buzz.listSpokeSettlements(
                    cloneSpokeModel(model),
                    act.bale,
                    state,
                ),
            )

        case Act.START_LOOPBACK_SPOKE:
            void Buzz.startLoopbackSpoke(model, act.bale, state)
            return model

        case Act.STOP_LOOPBACK_SPOKE:
            void Buzz.stopLoopbackSpoke(model, act.bale, state)
            return model

        default:
            return model
    }
}
