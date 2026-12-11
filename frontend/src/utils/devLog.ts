export function devError(...args: unknown[]): void {
  if (import.meta.env.DEV) {
    console.error(...args)
  }
}

export function devWarn(...args: unknown[]): void {
  if (import.meta.env.DEV) {
    console.warn(...args)
  }
}
