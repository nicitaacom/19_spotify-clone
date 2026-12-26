# Drag and drop

## Current implementation

| Path | Responsibility |
| --- | --- |
| `app/(site)/slow-and-reverb/hooks/useDocumentDrag.ts` | File-drag detection, capture-phase navigation prevention, cancellation cleanup, and an optional file callback |
| `components/AddASongModal.tsx` → `SongScreenDrop` | Full-screen upload hint; routes dropped files to the song and cover inputs |
| `libs/droppedFileKind.ts` | Classifies song and cover files by name and MIME type, including empty desktop MIME types |
| `app/(site)/slow-and-reverb/components/FullScreenDropOverlay.tsx` | Full-screen drop hint shared by the audio editors; takes the dropped file |
| `app/(site)/slow-and-reverb/components/FileDropZone.tsx` | Click-to-browse box on the audio editors' empty state |

This repository uses native drag events. The `ReactImageUploading`, publish, support-chat, and follow-up components from the earlier version of this guide belong to another project.

## Detection and browser navigation

`useDocumentDrag` listens at the window capture phase, before a child input, modal, or React event handler can stop the event from reaching document bubbling listeners.

Only file drags show the hint. During a protected drag, `dataTransfer.files` may still be empty, so detection also checks `dataTransfer.types` for `Files` and `dataTransfer.items` for file items. Text and link drags retain their normal behavior.

For file drags, both `dragover` and `drop` call `preventDefault()`. Canceling `dragover` makes the page a valid drop target. Canceling `drop` prevents the browser from opening the file or navigating away. Clearing `isDragging` by itself does not cancel navigation.

A drag-depth counter handles enter/leave pairs across child elements. Moving between fields must not flash the overlay. Repeated `dragover` events keep the hint active even if the browser missed the initial `dragenter`.

## Upload modal

The modal passes its file handler directly to the hook:

```tsx
const { isDragging } = useDocumentDrag(files => {
  if (!disabled) onFiles(files)
})
```

The hook reads the files synchronously during `drop`, clears the hint, and calls the current callback. A callback claims the drop with `stopPropagation()`, so an editor underneath an open upload modal does not also load that song. Other window capture listeners can still reset their own drag state.

`SongScreenDrop` renders its hint through a portal with `pointer-events-none`. It does not need to receive the drop itself: the capture listener owns delivery. There is no second document-bubbling drop listener.

`applyDroppedFiles` classifies the files, assigns them to the corresponding file inputs, and invokes the existing song/image change handlers. A combined drop can fill both inputs. Metadata extraction and cover previews use the same path as file-picker selection.

While the form is busy or a confirmation is open, the callback ignores new files. The hook still cancels file navigation, and the hint stays hidden.

## Cancellation and stale hints

A drop, `dragend`, leaving the window, Escape, window blur/focus, pointer activity, page hiding, or tab hiding clears the drag state. Escape during an active drag is consumed before the modal handles it as a close request.

An inactivity timer also clears the hint after 1.5 seconds without a file drag event. This covers external file-manager drags that end without sending the page `drop`, `dragleave`, or `dragend`. Normal `dragover` events renew the timer while a drag continues. File-picker focus changes and regular pointer movement clear stale hints immediately.

In a drag from Dolphin, `dragover` arrives only while the mouse moves, so the hint hides when the mouse is held still. The drop still works, because it does not depend on the hint.

Unmounting removes the capture listeners and pending timer. The callback is kept current after each render rather than captured from the first render.

## Shared editor overlays

Editors call `useDocumentDrag()` without a callback and pass `isDragging` and their file handler to `FullScreenDropOverlay`. The overlay is a hint only (`pointer-events-none`). It takes the file with its own `drop` listener on `window`, so a drop anywhere on the page reaches it. An open upload modal still claims its own drops: its capture-phase `stopPropagation()` keeps the event from that listener.

The hint is never the drop target. On release Brave sends `pointermove` before `drop`, the hook hides the hint, and a drop on a removed element never arrives: the browser then opens the file in a new tab.

```tsx
const { isDragging } = useDocumentDrag()

return <FullScreenDropOverlay isDragging={isDragging} onFile={loadFile} />
```

Every audio editor renders the overlay in both of its states, before the first file and while a file is open, so a new drop replaces the open file. The overlay is a portal into `document.body`: inside the page it would be under the bottom player bar.

A drag hint always uses `pointer-events-none`. Never give an element that can be hidden mid-drag its own `onDrop`. `FileDropZone` has no drop handler, else one drop would open the song twice.

When wrapping an existing drop handler, call that handler as well as your cleanup. JSX event props replace one another; they do not merge. Losing the handler that calls `preventDefault()` allows browser navigation.

## Verification

Run the drag lifecycle and file-routing regressions:

```sh
node --experimental-strip-types --test tests/documentDrag.test.mjs libs/droppedFileKind.test.mjs
```

Browser checks should use native file drag/drop events and verify:

- Idle pages and text/link drags show no file hint.
- A continuing file drag keeps the hint visible across field boundaries.
- Dropping an audio file fills the song input without opening a tab, including over a child that stops bubbling.
- Dropping a song and cover together fills both inputs.
- Canceling, opening/closing a file picker, or losing the final drag event cannot leave the overlay stuck.
- Busy forms ignore file changes while still preventing navigation.
- Shared editor overlays receive the file once; an open upload modal claims its own drops.

A simulated drop passes even when a real one fails: it skips the `pointermove` that Brave sends on release. After a drag change, drag a song in from Dolphin and check that it opens in the same tab.
