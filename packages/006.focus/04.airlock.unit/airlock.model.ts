import type Airlock from './fce/airlock.interface.js'
import type { AirlockViolationReceipt } from './fce/airlock.interface.js'

export class AirlockModel implements Airlock {
    idx: string = 'air00'
    totalChecks: number = 0
    totalBlocked: number = 0
    violations: AirlockViolationReceipt[] = []
}
