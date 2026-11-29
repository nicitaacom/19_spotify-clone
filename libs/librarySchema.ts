const libraryFunctions = /\b(?:resolve_song_access|list_playable_song_files|create_library_playlist|owned_backup_paths|library_storage_owners|restore_library_owner_rows)\b/

export const libraryUnavailableMessage = "The library database update is pending. Try again after the update."

export function isLibrarySchemaMissing(error: unknown): boolean {
  const failure = error as { code?: string; message?: string } | null
  return (failure?.code === "PGRST202" || failure?.code === "42883") && libraryFunctions.test(failure.message ?? "")
}

let warned = false

export function warnLibrarySchemaMissing() {
  if (warned) return
  warned = true
  console.warn("Supabase could not find a library function. Run the library permissions migration in the Supabase SQL Editor, then reload the page.")
}
