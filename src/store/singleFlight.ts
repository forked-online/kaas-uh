/** Runs one at a time. Calls made during a run collapse into one follow-up with the newest arguments. */
export function latestOnly<A extends unknown[]>(task: (...args: A) => Promise<void>) {
  let running: Promise<void> | null = null
  let queued: { args: A; waiters: { resolve: () => void; reject: (cause: unknown) => void }[] } | null = null

  const start = (args: A): Promise<void> => {
    const current: Promise<void> = task(...args).finally(() => {
      running = null
      const next = queued
      queued = null
      if (next) {
        start(next.args).then(
          () => next.waiters.forEach((w) => w.resolve()),
          (cause: unknown) => next.waiters.forEach((w) => w.reject(cause)),
        )
      }
    })
    running = current
    return current
  }

  return (...args: A): Promise<void> => {
    if (!running) return start(args)
    return new Promise<void>((resolve, reject) => {
      queued = { args, waiters: [...(queued?.waiters ?? []), { resolve, reject }] }
    })
  }
}
