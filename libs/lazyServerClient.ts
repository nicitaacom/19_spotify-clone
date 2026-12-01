// Next.js loads route modules during the build. Connect when a request first accesses the client.
export function lazyServerClient<T extends object>(create: () => T): T {
  let instance: T | undefined

  return new Proxy({} as T, {
    get(_target, property) {
      const client = (instance ??= create())
      const value: unknown = Reflect.get(client, property)
      return typeof value === "function" ? value.bind(client) : value
    },
  })
}
