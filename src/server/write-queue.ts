/**
 * Runs tasks with the same key one after another, so a read-modify-write
 * cannot interleave with another one for that key.
 */
export function createWriteQueue() {
  const queues = new Map<number, Promise<unknown>>();

  function run<T>(key: number, task: () => Promise<T>): Promise<T> {
    // A failed task rejects only for its own caller; the next one still runs.
    const result = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(task);
    queues.set(key, result);
    // then(cleanup, cleanup) rather than finally: finally would pass the
    // rejection on to a promise nobody awaits.
    const cleanup = () => {
      if (queues.get(key) === result) queues.delete(key);
    };
    result.then(cleanup, cleanup);
    return result;
  }

  return {
    run,
    /** Resolves once every task queued so far has finished, failed or not. */
    settle: () => Promise.allSettled([...queues.values()]),
    pendingKeys: () => queues.size,
  };
}

export type WriteQueue = ReturnType<typeof createWriteQueue>;
