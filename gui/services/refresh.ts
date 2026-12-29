// Never invalidate a slow same-server request just because another event
// arrived. All callers during a pass share one follow-up, so callers awaiting
// a write refresh need not wait for a permanent stream of future events.
export function refreshQueue(current: () => string | null, load: () => Promise<void>) {
  interface Pass {
    server: string | null
    done: Promise<void>
    next?: Promise<void>
  }
  let active: Pass | undefined
  function refresh(): Promise<void> {
    const server = current()
    const previous = active
    if (previous && previous.server === server) {
      previous.next ??= previous.done.then(() => {
        if (server === current() && !active) return refresh()
        if (active?.server === server) return active.done
      })
      return previous.next
    }
    // A server switch starts immediately. An older completion must not
    // release the new server's lock or replace its snapshot.
    const pass: Pass = { server, done: load() }
    active = pass
    pass.done = pass.done.finally(() => {
      if (active === pass) active = undefined
    })
    return pass.done
  }
  return refresh
}
