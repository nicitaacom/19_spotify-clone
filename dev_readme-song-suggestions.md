# Song suggestions

## New catalog requests

**Suggest a song** opens `/suggest-a-song` for signed-in listeners. The form requires a title, artist, MP3 or M4A up to 50 MiB, and JPG, PNG, WebP, or AVIF cover up to 5 MB. The optional HTTPS audio link is a reference for the reviewer.

`19_song_requests` stores drafts, review decisions, private media paths, and the catalog song ID after publication. `19_song_request_quotas` gives listeners five slots per UTC calendar month. Submitting uses a slot. Approval returns that slot to the allowance it was charged against, and rejection keeps the slot used. The admin's **Reset limit** action restores the submitter's current allowance to five and keeps the request history. Upload retries reuse the draft, which expires after one hour.

The owner-only **Song Suggestions** queue lives at `/song-suggestions`. Approving a request opens **Add a song** with both files and the track details filled in. The owner selects a playlist and publishes through the normal Create action. Approved requests can be reopened until publication succeeds.

Apply the [catalog requests migration](supabase/migrations/20261129210200_song_requests.sql) and then the [approval allowance migration](supabase/migrations/20261129220000_song_request_approval_quota.sql) before deploying the app. For an existing catalog request installation, apply the approval migration to credit earlier approvals. A listener can upload only to the paths assigned to their active draft in the two private media buckets. Review previews use links that expire after 15 minutes.

Rejecting a catalog request deletes the submitted audio and cover through Supabase Storage, then deletes the request row. Later activity retries failed deletes. Remaining rejected requests can also be deleted from the **Rejected** tab. Successful publication removes the staged files, and expired drafts are cleaned up as well.

## Edits to existing songs

Signed-in listeners can propose a new title, author, or tags for a song they are allowed to play. The site admin approves or rejects the whole suggestion. The listener is not told the result.

## Table

`19_song_suggestions` holds one pending row per song and user. A second pending suggestion for the same song replaces the first. A user can have at most 20 pending rows. There are no row policies. Server routes use the service role.

## Routes

- `POST /api/songs/[id]/suggestions` — signed-in user who can play the song. Title and author are at most 200 characters. Tags go through `parseSongTags`. At least one field must differ.
- `GET /api/suggestions` — admin. Pending rows, each with the song's current title, author, and tags.
- `PATCH /api/suggestions/[id]` — admin, body `{ action: "approve" | "reject" }`. Approve updates `19_songs` with the non-null fields. Tags replace the previous tags.

## Screens

Eligible playlist rows show **Suggest edit** to signed-in listeners. Admin review uses the metadata-edit endpoints above.
