# Batch 3.10 and 3.11 design — Photo Collage

> **Status:** written by Claude Code on 2026-12-23 from the owner's answers (D72). It covers two batches: **3.10**, the editor (§1–§10), and **3.11**, captions, layouts, filters and the draft kept in this browser (§11).
> **Related:** D38 (file limits style), D47–D51 (Text to Image, whose plumbing this shares), D72; [`tools.md`](../design/tools.md), [`ui-ux-and-accessibility.md`](../design/ui-ux-and-accessibility.md), [`security-and-privacy.md`](../design/security-and-privacy.md) §1–§3 and §8, [`performance-and-dependencies.md`](../design/performance-and-dependencies.md); code: `frontend/src/tools/image/text-to-image/` (`logic.ts`, `canvas.ts`, `fonts.ts`, `index.tsx`).
> **Browser only.** No server work, and no `deploy/` or CSP change: the app CSP already allows `img-src 'self' data: blob:` and same-origin fonts.

---

## 1. What the user gets

`/tools/photo-collage` opens a blank canvas. The user adds photos (picker, drag and drop, or paste) and arranges them freely: move, resize, trim, crop, rotate, flip, stack, align, and style each one with a border, rounded corners, a shadow and opacity. The result is exported as PNG, JPEG or WebP, or copied to the clipboard. Batch 3.11 adds text captions, one-click layouts, photo filters, and a draft that survives closing the tab. Nothing is uploaded, and exports carry no camera or location data.

## 2. Shared code (one copy, used by both tools)

These parts already exist and are tested in Text to Image. They move to `frontend/src/lib/` and both tools import them:

| Moves to `frontend/src/lib/` | From | Batch |
| --- | --- | --- |
| Undo history with coalescing (`createHistory`, `commit`, `breakCoalescing`, `undo`, `redo`, …) | `text-to-image/logic.ts:453–501` | 3.10 |
| Export formats, scales and caps; `planExport` (8192 px per side, 32 MP, names the largest scale that fits) | `logic.ts:18–19`, `logic.ts:812–854` | 3.10 |
| A generic safe file-name helper (the cleaning part of `exportFileName`) | `logic.ts:856–870` | 3.10 |
| Canvas to file with the MIME check (`toBlob` + the checks in `exportDocument`), `canCopyImage`, `copyImageToClipboard` | `canvas.ts:277–326` | 3.10 |
| Image-file checks and decoding: accepted types, `sniffImageSize`, the 25 MB / 50 MP header check, decode with a plain error | `logic.ts:21–22`, `logic.ts:875–936`, `canvas.ts:327–338` | 3.10 |
| Font catalogue and loader (`FONT_CATALOG`, `fontDef`, `fontCss`, `effectiveWeight`, `FontFace` registration) | `logic.ts:30–74`, `logic.ts:168–191`, `fonts.ts` | 3.11 |

Rules:
- Pure helpers and DOM helpers live in separate modules, so a tool's `logic.ts` imports only pure ones (golden rule 4).
- Tests move with the code and keep every case. Text to Image keeps the tests for what stays in its folder.
- Text to Image behaves exactly as before. Its user path is checked again in both batches.
- Nothing in `lib/` that these tools use may be imported by eager code (app shell, registry, any `meta.ts`). Eager JS grows only by the new meta.
- Text styling, layout and themes stay in Text to Image. Captions (3.11) draw their simpler text themselves; generic helpers such as grapheme splitting and line breaking (`logic.ts:622–677`) may move to `lib/` too, if both tools use them.

## 3. Document model

- **Canvas:** width and height (64–8192 px), background (solid, linear gradient as in Text to Image, or transparent).
- **Layers,** bottom to top. Two kinds: **photo** (3.10) and **caption** (3.11). Every layer has an id, name, position, width, height, rotation, opacity, hidden and locked.
  - Positions are offsets of the layer's centre from the canvas centre (as D50), so changing the canvas size keeps the arrangement centred.
- **Photo layer:**
  - `photoId` (a picture in the photo store);
  - `crop`: the visible rectangle, in the photo's own pixels;
  - `shape`: rectangle, rounded, or ellipse (a circle when the frame is square);
  - flip horizontal and vertical;
  - style: border width and colour, corner radius, shadow (colour, blur, offset), and, in 3.11, filters.
- **Invariant:** the frame's aspect ratio always equals the crop's, so a photo is never stretched. Every operation keeps this true, and a test proves it.
- **Photo store:** a map from `photoId` to the decoded picture (and its size, name and whether it has transparency). It lives **outside the undo history**, as D50 does for the background picture.
  - Duplicating a layer shares the picture.
  - A picture is released only when neither the document nor the undo history uses it. So undoing a delete brings the photo back.
  - "Start over" (3.11) releases everything.
- **History:** the document only, 100 steps. A drag, a slider run or an arrow-key run is one step, as in D50.

## 4. Adding photos

- **Ways in:**
  - the picker, with several files at once;
  - drag and drop anywhere on the editor;
  - paste (Ctrl/Cmd+V), but only when focus isn't in a text field.
- **Accepted:** PNG, JPEG, WebP, GIF (its first frame), BMP, and AVIF where the browser can decode it.
  - **HEIC/HEIF** is recognised from its header. If this browser can't decode it, the message is: "HEIC photos open only in Safari. Convert it to JPEG first."
  - Other files are skipped, and one message counts them ("2 files skipped: not pictures").
- **Before decoding:** at most 25 MB and 50 MP, read from the header (the shared check from §2).
- **Decoding:**
  - Phone photos appear upright: the EXIF orientation is applied.
  - The picture is then downscaled **once** to the working size (§10).
  - The original file is never kept, in memory or in the draft.
- **Placement:** a new photo is centred, fitted inside about 60% of the canvas, offset a little from the previous one, and selected.
  - **Fill canvas** makes a photo cover the whole canvas with a centred crop and sends it to the back.
- **Many at once:** photos are added one by one with a progress count, and the editor stays responsive. Past the photo cap, the rest are skipped with a message.

## 5. Editing

- **Select:**
  - a click selects the topmost visible, unlocked layer under the pointer, respecting rotation;
  - Shift+click adds or removes a layer;
  - dragging on an empty part of the canvas draws a selection box;
  - Ctrl/Cmd+A selects all, Esc clears.
  - Locked layers can still be selected in the layer list.
- **Move:** drag. Arrow keys move 1 px, Shift+arrow 10 px.
- **Resize:**
  - corner handles scale proportionally (Alt scales from the centre);
  - **edge handles trim** that side: the frame and the crop change together, and stop at the photo's own edge;
  - minimum size about 16 px.
- **Rotate:** a handle above the frame (Shift snaps to 15°), a number field, and flip horizontal and vertical buttons. Rotation keeps the centre.
- **Snapping** (amended by D73 point 7 and D74):
  - on by default, with a toggle; holding Alt while dragging skips it (D73: Ctrl/Cmd already adds to the selection);
  - moving and resizing both snap (D74): a move snaps the box around the layers; a resize snaps only the edges that move, and only at rotations that are a multiple of 90°;
  - snaps to the canvas edges and centre lines, and to other layers' edges and centres;
  - within 8 screen px (`SNAP_THRESHOLD`), with guide lines shown while it snaps.
- **Several selected:**
  - they move together;
  - align left, centre, right, top, middle or bottom: to the selection, or to the canvas when only one layer is selected;
  - distribute horizontally or vertically (three or more);
  - delete, duplicate, hide and lock apply to all of them.
- **Stacking:** forward, backward, to front, to back, from buttons and from the layer list.
- **Layer list:** a thumbnail and a name for each layer, with hide, lock, duplicate, delete and reorder; all of it works by keyboard.
- **Properties panel:**
  - number fields for X, Y, width, height and rotation;
  - the style controls (§7);
  - Fill canvas, and Crop.
- **Pointer, pen and touch:**
  - Pointer Events throughout;
  - handles get a larger hit area on coarse pointers;
  - two-finger pinch is out of scope (§12).
- **Shortcuts,** ignored while typing in a field:

  | Keys | Action |
  | --- | --- |
  | Ctrl/Cmd+Z | undo |
  | Ctrl/Cmd+Shift+Z or Ctrl+Y | redo |
  | Delete or Backspace | delete |
  | Ctrl/Cmd+D | duplicate |
  | Enter (on a photo) | crop |
  | Esc | leave crop mode, or clear the selection |

## 6. Crop

- **Enter crop mode:** double-click a photo, press Enter, or click Crop. The whole photo shows dimmed outside the frame.
- **Position and zoom:**
  - drag to pan the photo inside the frame;
  - zoom with a slider, the mouse wheel or trackpad, or + and −;
  - arrow keys pan, for keyboard users;
  - the photo always covers the frame, so there are no empty corners.
- **Aspect presets:** free (keeps the current frame), original, 1:1, 4:5, 3:2, 16:9 and 9:16. Changing the aspect keeps roughly the frame's area and re-centres the crop.
- **Shape:** rectangle, rounded (using the corner radius), or ellipse.
- **Finish:**
  - Done or Enter applies, Esc cancels;
  - Reset crop shows the whole photo again;
  - a crop is one undo step.

## 7. Style and the scale rule

- **Per photo:**
  - border: width and colour, drawn inside the shape so it never changes the layout;
  - corner radius;
  - shadow: on or off, colour, blur and offset;
  - opacity: the photo, its border and its shadow fade as one, as D50 does for text.
- **Scale rule:**
  - Every length in an effect is in canvas pixels and is multiplied by the export scale. That covers border, radius, shadow blur and offset, and filter blur (3.11).
  - So a 3× export looks exactly like the preview, only sharper.
  - A test, or a pixel comparison of a 1× export against a 3× export scaled down, proves it.

## 8. Canvas, background and view

- **Size presets:**

  | Preset | Size |
  | --- | --- |
  | Square | 1080×1080 |
  | Story | 1080×1920 |
  | Link | 1200×630 |
  | Banner | 1500×500 |
  | A4 at 300 dpi | 2480×3508 |
  | 4×6 in photo at 300 dpi | 1800×1200 |
  | Custom | 64–8192 px |

  A swap button turns portrait into landscape and back.
- **Changing the size** keeps the arrangement centred. **Fit everything** scales and moves all layers together so they fit inside the canvas with a small margin.
- **Background:** solid, linear gradient, or transparent (a checkerboard in the preview).
- **View zoom:** fit to the screen, or 50–200%, so large canvases such as A4 stay usable. The editing view is drawn at screen resolution, not export resolution.

## 9. Export

- As D51:
  - PNG, JPEG (with quality; it fills the background colour, or white when the background is transparent) and WebP;
  - 1×, 2× or 3×;
  - the shared caps are checked before drawing, with a message naming the largest scale that fits;
  - the MIME check;
  - Copy PNG.
- **No metadata:** exports carry no EXIF, camera or location data, because the picture is redrawn. The UI says so in one line.
- **File name:** `photo-collage.<ext>`; from 3.11 on, the first caption's text cleaned with the shared helper.
- **What's drawn:** hidden layers are left out, and anything outside the canvas is clipped.

## 10. Limits

These are starting values. The builder measures them and records the final ones as Builder's Calls.

| Limit | Starting value |
| --- | --- |
| Photos per collage | 30 |
| Per file, before decoding | 25 MB and 50 MP (as D50) |
| Working size after adding | long side at most 2560 px, never enlarged |
| Decoded photo memory at the cap | about 600 MB (30 × 2560×1920 × 4 bytes). The builder measures it with 30 phone photos and lowers the values if a typical laptop struggles |
| Captions (3.11) | 20 layers, 1,000 characters each (as D50) |
| Canvas | 64–8192 px per side |
| Export | 8192 px per side, 32 MP (as D50 and D51) |
| Undo history | 100 steps |
| Draft in this browser (3.11) | a size cap (for example 150 MB), with a message when it's exceeded |

A full-page photo on A4 at 2560 px prints at about 220 dpi, which is fine for home printing.

## 11. Batch 3.11: captions, layouts, filters, draft

### Captions (D72 point 2)
- **A caption layer has:**
  - multi-line text;
  - a font: the eight bundled fonts, through the shared loader (§2), or the system stacks;
  - size and colour;
  - bold, where the font has one (D48);
  - alignment;
  - outline: width and colour;
  - shadow: on or off, colour, blur and offset.
- **Not included:** gradient fill, letter spacing and themes stay in Text to Image.
- **Editing:** captions move, rotate, snap (when moved and when resized, D74), align and stack like photos. Corner handles scale the font size. The text is typed in the properties panel, not on the canvas.
- **Fonts and export:** an export waits for the fonts. If one failed to load, it refuses with a message (D49).

### Layouts (D72 point 3)
- **Templates:**
  - grids: 2×2, 3×3, 2×3 and 3×2;
  - an automatic grid for the number of selected photos;
  - one large photo with two small ones, and one large with three small;
  - a horizontal strip and a vertical strip.
- **Settings:** gap, outer padding, and a corner radius for every cell.
- **Applying a layout:**
  - It fills the cells with the selected photos, or with all photos when none are selected, in layer order.
  - Each photo's frame becomes its cell, and its crop becomes a centred cover crop.
  - Photos without a cell stay where they are, and captions aren't touched.
  - The whole change is one undo step.
- **Afterwards,** every photo is an ordinary, freely editable layer. The template is not remembered.

### Filters (D72 point 4)
- **Per photo:**

  | Filter | Range |
  | --- | --- |
  | Brightness, contrast, saturation | −100 to +100 (0 = off) |
  | Grayscale, sepia | 0–100% |
  | Blur | 0–20 px at 1×, scaled with the export (§7) |

  A Reset filters button sets them all back to off.
- **Same result in every supported browser:**
  - use `CanvasRenderingContext2D.filter` where the browser supports it;
  - use a pixel-level fallback where it doesn't (check Safari).
- **Smooth dragging:** the filtered picture is cached for each photo and filter setting.

### Draft kept in this browser (D72 point 5, `security-and-privacy.md` §3)
- **Storage:** an IndexedDB database owned by the tool (for example `rhea-photo-collage`) with one draft:
  - the document as JSON, with a version number;
  - the photos as Blobs: the working-size picture re-encoded as WebP, or PNG when it has transparency. Never the original file, so no EXIF.
- **When it saves:**
  - automatically, about a second after each change, and when the page is hidden;
  - one transaction per save;
  - photos the document no longer uses are deleted from storage.
- **On open:** the draft is restored with a line such as "Restored your collage from this browser (saved 10:42)". The undo history starts empty.
- **In the tool:**
  - a status: saving, saved in this browser, or paused;
  - **Start over**, with a confirmation, deletes the draft and empties the editor.
- **When something fails:**
  - storage unavailable (private window, blocked) or full: the editor keeps working, and the status says "paused" with the reason;
  - corrupt data, or a version it doesn't know: ignored, never crashes, and Start over is offered.
- **Two tabs:** the last save wins, and a save never leaves a half-written draft. Telling the other tab is a Builder's Call.

## 12. Tests and verification

**Pure tests** (`logic.test.ts`, with empty and malformed input):
- **Layers:** add, delete, duplicate, reorder, hide and lock.
- **Transforms:**
  - proportional scale;
  - trim keeps the aspect invariant from §3;
  - rotation normalisation;
  - hit testing on rotated layers.
- **Selection and arrangement:** snapping candidates; align and distribute; stacking.
- **Crop maths:** pan and zoom clamps, aspect changes, reset.
- **Canvas:** Fit everything, Fill canvas.
- **Adding photos:** working size, caps, skip messages, HEIC detection.
- **History:** a photo comes back after deleting it and undoing.
- **Export:** the scale rule.
- **3.11:**
  - layout cell maths for every template (gap, padding, 1 to N photos, more photos than cells);
  - filter clamps, and the pixel fallback on a small `ImageData`;
  - draft serialisation and validation: corrupt JSON, an unknown version, a missing photo, over the cap.

**Shared `lib/` modules:** their moved tests keep every case.

**User path, Batch 3.10** (`pnpm dev`, `/tools/photo-collage`):
1. Add twelve phone photos, including one rotated by its EXIF data, a transparent PNG, a GIF, and a HEIC in Chrome.
2. Arrange them. Select several and align them.
3. Crop one into a circle. Rotate one, and add a border and a shadow.
4. Delete a photo, then undo.
5. Switch to Story, then use Fit everything.
6. Export PNG, JPEG and WebP at 3×, and open the files. Show that there's no EXIF or location data, for example with the site's EXIF viewer.
7. Copy to the clipboard.
8. Check light and dark mode, 375 px wide, and keyboard only.

Then check Text to Image's user path again. Through the gateway (production image with `deploy/nginx.conf`): an export works, and there's no CSP violation.

**User path, Batch 3.11:**
- Two captions in two fonts.
- Layouts with 4 photos and with 7.
- Each filter at 1× compared with 3×.
- Reload, and the collage comes back exactly.
- Start over, and the draft is gone (DevTools → Application → IndexedDB).
- With storage blocked, the status shows "paused" and the editor still works.
- Text to Image's fonts are unchanged.

**Both batches:**
- the tool has its own chunk;
- eager JS grows only by the meta (report the total);
- fonts load only in the two text tools;
- `pnpm check` is green.

## 13. Out of scope

- Two-finger pinch and rotate gestures.
- Resizing or rotating a group of layers together.
- Typing directly on the canvas.
- Project files (the owner chose 4a, not 4c).
- Background removal (the "Later" `background-remover`).
- SVG export (D47).
- A sticker or shape library.
- Cloud sync, or more than one saved draft.
