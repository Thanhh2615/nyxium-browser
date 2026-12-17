export type LifecycleOperation = "start" | "stop" | "cleanup" | "update" | "delete";

export const LIFECYCLE_PRIORITY: Record<LifecycleOperation, number> = {
  stop: 3,
  cleanup: 2,
  start: 1,
  update: 1,
  delete: 1,
};

interface QueuedTask<T> {
  seq: number;
  profileId: string;
  op: LifecycleOperation;
  priority: number;
  work: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

export class LifecycleAdmissionController {
  private readonly concurrencyLimit: number;
  private readonly reservedEmergencySlots = 1;
  private active = 0;
  private nextSeq = 0;
  private readonly busyProfiles = new Set<string>();
  private readonly queue: Array<QueuedTask<unknown>> = [];

  constructor(concurrencyLimit = 8) {
    if (!Number.isInteger(concurrencyLimit) || concurrencyLimit < 2) {
      throw new Error("LifecycleAdmissionController requires concurrencyLimit >= 2 to reserve stop/cleanup slot");
    }
    this.concurrencyLimit = concurrencyLimit;
  }

  activeCount(): number {
    return this.active;
  }

  queuedCount(): number {
    return this.queue.length;
  }

  private canRunOp(op: LifecycleOperation): boolean {
    if (op === "stop" || op === "cleanup") {
      return this.active < this.concurrencyLimit;
    }
    return this.active < this.concurrencyLimit - this.reservedEmergencySlots;
  }

  private pump(): void {
    while (this.queue.length > 0) {
      let bestIdx = -1;
      for (let i = 0; i < this.queue.length; i += 1) {
        const cand = this.queue[i];
        if (!cand) continue;
        if (this.busyProfiles.has(cand.profileId)) continue;
        if (!this.canRunOp(cand.op)) continue;
        const best = bestIdx !== -1 ? this.queue[bestIdx] : undefined;
        if (
          !best ||
          cand.priority > best.priority ||
          (cand.priority === best.priority && cand.seq < best.seq)
        ) {
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const [task] = this.queue.splice(bestIdx, 1);
      if (!task) break;
      this.startTask(task);
    }
  }

  private startTask<T>(task: QueuedTask<T>): void {
    this.active += 1;
    this.busyProfiles.add(task.profileId);

    Promise.resolve()
      .then(() => task.work())
      .then(
        (res) => {
          task.resolve(res);
        },
        (err) => {
          task.reject(err);
        }
      )
      .finally(() => {
        this.active -= 1;
        this.busyProfiles.delete(task.profileId);
        this.pump();
      });
  }

  run<T>(profileId: string, op: LifecycleOperation, work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        seq: (this.nextSeq += 1),
        profileId,
        op,
        priority: LIFECYCLE_PRIORITY[op],
        work,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.pump();
    });
  }
}
