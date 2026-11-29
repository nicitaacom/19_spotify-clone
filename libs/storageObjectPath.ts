export function isStorageObjectPath(path: unknown): path is string {
  if (typeof path !== "string" || !path || path.length > 1024 || /[\\%?#\p{Cc}]/u.test(path)) return false
  return path.split("/").every(segment => segment && segment !== "." && segment !== "..")
}
