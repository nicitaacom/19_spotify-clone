# Embed

## Pill

`/embed` shows one song in `components/MusicRecommendation.tsx`, mounted by `app/embed/EmbedClient.tsx`.

The name is `author — title`, or the title alone when the author is empty. It stays on one line. A longer name ends with an ellipsis. The full name is the link title.

The pill is black with a white 2px border. The page leaves padding above it so that top border and the close ear stay inside the frame. `libs/embedFrame.ts` sets the frame to 420 by 160.

The checkbox under the name is Never show again.

## Play

`/api/songs/[id]/play` signs an audio address for 1 hour. The pill requests it when it opens. A host page such as outreach-tool can keep the pill open for longer than that.

| When | What `EmbedClient.tsx` does |
| --- | --- |
| Play is clicked and the address has 10+ minutes left | plays that address |
| Play is clicked and the address has less than 10 minutes left | requests a new address, goes on from the same second |
| The address expires in the middle of a song | requests a new address, goes on from the same second |
| Play is clicked again while the new address is on the way | stops the start |
| Play fails for another reason | shows the error under the pill, the next click requests a new address |

Storage answers an expired address with HTTP 400 and JSON. The browser reports that as `NotSupportedError`, "no supported source was found. code 9."

`tests/vitest/player/embedPlay.test.tsx` covers these cases with a fake audio element.
