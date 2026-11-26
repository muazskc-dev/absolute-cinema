# Cinema Lobby Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the desktop UI from a server-style dashboard into a streaming-style "lobby" app for two people, keeping the monochrome theme.

**Architecture:** UI-only change in `apps/desktop/src` plus three small Rust commands for locally captured film frames. The app store, sync client and `useRoomSync` keep their behaviour; screens and layout around them are replaced.

**Tech Stack:** React 19, TypeScript, Tailwind 4, motion, lucide-react, Tauri 2, Rust, mpv JSON IPC.

**Spec:** `docs/superpowers/specs/2026-11-26-cinema-lobby-redesign-design.md`

## Global Constraints

- UI copy is English. Code, comments and commit messages are English.
- No server or protocol change. No new dependency; the only manifest addition is making `base64` (already in `Cargo.lock`) a direct crate dependency.
- Keep the color tokens in `styles.css`. Larger card radius (`rounded-2xl`), pill (`rounded-full`) primary actions, slight card scale on hover. A black scrim, solid or gradient, is allowed behind text on images; contrast stays WCAG AA.
- Every control is keyboard reachable with a visible focus ring; motion respects `reducedMotion` and `prefers-reduced-motion`.
- Layouts must work at 1100×720 (the window minimum) without horizontal scroll.
- No main screen shows engine, IPC, PID, codec or hwdec wording. Those stay in the Developer lab only.
- Never show what the server does not know: no "waiting for you", no online/offline presence, no resume promise for ended rooms.
- The video is a native window above the webview: nothing may be drawn over the video area. Dialogs, menus and popovers keep hiding it (`useOverlayOpen`).
- The desktop UI has no JS test runner and this work does not add one. Each task's gate is the build plus a live check; Rust code is tested with `cargo test`.
- Build gate (repo root): `npx --yes pnpm@12.18.0 --filter @absolute-cinema/desktop build` ends with `✓ built`. `pnpm-workspace.yaml` stays unchanged.
- Live check: start `services/api` (port 3000, local Postgres), Vite (1420) and `tauri dev` with WebView2 `--remote-debugging-port=9222`, all in the background. Screenshot the app page only, through CDP (never the whole desktop). Play the second participant with a throwaway Node script (guest → join → WebSocket) kept in the scratchpad. If the page is blank with "does not provide an export named", clear the WebView cache and reload.
- Commit after each task, ending the message with the attribution line in force for the session.

## Review Focus

1. A 100-character room name or 40-character display name (also one unbroken word): truncates; never pushes buttons off screen. (Tasks 1, 3)
2. mpv missing or failing to start on the watch screen: one plain error with **Try again**; no automatic retry loop. (Task 3)
3. The room is ended by the partner, or the user leaves it, while in theater mode: the window leaves fullscreen and the app chrome returns. (Task 5)
4. localStorage written by the current build (old preference keys, rooms without `progress`): loads without losing rooms or preferences. (Tasks 1, 8)
5. Server unreachable on first launch: the typed name stays in the field, an error shows, retry works and creates exactly one identity. (Task 7)

---

## File Structure

| File (under `apps/desktop/src`) | Responsibility | Change |
|---|---|---|
| `components/layout/TopNav.tsx` | Top navigation | create (replaces `Sidebar.tsx`, `AppHeader.tsx`) |
| `components/room/RoomCard.tsx`, `RoomArt.tsx` | Room card; frame or placeholder | create (replaces `RoomRow.tsx`) |
| `lib/rooms/lobby.ts` | Pure lobby selectors | create |
| `features/home/HomeScreen.tsx` | Lobby: hero and rows | rewrite |
| `features/rooms/MyRoomsScreen.tsx` | Open / Ended / Archived grid | create (replaces `ActiveRoomsScreen.tsx`, `features/history/RoomHistoryScreen.tsx`) |
| `hooks/use-video-host.ts` | Positions the native video window over an element | create (moved out of `PlayerSurface.tsx`) |
| `features/player/RoomTopBar.tsx`, `RoomStage.tsx` | Watch-screen header; video area states | create (`RoomTopBar` replaces `components/room/RoomHeader.tsx`) |
| `features/player/CinemaRoom.tsx`, `PlayerControls.tsx` | Watch layout, transport | rewrite / restyle |
| `features/chat/ChatPanel.tsx`, `lib/rooms/activity.ts` | Docked chat; activity text | create (replaces `ChatDrawer.tsx`, `ui/Drawer.tsx`) |
| `hooks/use-theater-mode.ts` | App fullscreen | create |
| `features/rooms/WaitingRoom.tsx` | Invitation screen | rewrite |
| `features/onboarding/NameGate.tsx` | First-run name | create |
| `hooks/use-room-art.ts`, `src-tauri/src/commands/art.rs` | Film frame capture and read | create |

`PlayerSurface.tsx` and `SourceBar.tsx` remain, used only by the Developer lab.

---

### Task 1: Top navigation, room cards and My rooms

**Files:** create `components/layout/TopNav.tsx`, `components/room/RoomCard.tsx`, `components/room/RoomArt.tsx`, `features/rooms/MyRoomsScreen.tsx`; modify `lib/rooms/types.ts`, `stores/app-store.tsx`, `components/layout/AppShell.tsx`, `features/rooms/RoomScreen.tsx`, `features/settings/SettingsScreen.tsx`; delete `Sidebar.tsx`, `AppHeader.tsx`, `ActiveRoomsScreen.tsx`, `RoomHistoryScreen.tsx`.

**Interfaces — Produces:**
- `type RoomsTab = "open" | "ended" | "archived"`; `View` replaces `{kind:"active"}` and `{kind:"history"}` with `{ kind: "rooms"; tab?: RoomsTab }`.
- `Preferences` loses `sidebarCollapsed`, `defaultPasswordProtection`, `showArchivedByDefault` (the Archived tab replaces the last one). `loadPreferences` ignores unknown stored keys.
- `RoomArt({ room, className }: { room: RoomSummary; className?: string })`: for now always the placeholder (first grapheme of the name on `surface-2`, `aria-hidden`). Task 8 adds the image.
- `RoomCard({ room }: { room: RoomSummary })`: art, name, one meta line (`With {partner}` or `No one else yet`, then relative time), status text, `RoomActionMenu`. The card body is one button: open rooms call `openRoom`; ended rooms `navigate({kind:"room", roomId})` to the ended notice (`openRoom` refuses ended rooms); archived rooms call `unarchiveRoom`. Names truncate with a `title`.
- `NewRoomCard()`: dashed card, "New room" / "or join with a link"; two separate buttons.

- [ ] **Step 1:** Update types and store. Every former `setView({ kind: "history" })` becomes `{ kind: "rooms", tab: "ended" }` (room ended/left) or `tab: "archived"` (after archiving the open room); toast text says "My rooms" instead of "Room history".
- [ ] **Step 2:** Build `TopNav`: wordmark "ABSOLUTE CINEMA" (to lobby), **Lobby**, **My rooms** (`aria-current` on the active one); right side **Join with link** (ghost), **New room** (primary pill), settings icon button, avatar with initials of `me.displayName` (decorative, `title` = name). `AppShell` renders it above `main`, hides it when `view.kind === "room"`, and drops the `Ctrl+B` handler and collapse logic. The Developer lab is reached only from Settings.
- [ ] **Step 3:** Build `RoomArt`, `RoomCard`, `NewRoomCard`, then `MyRoomsScreen`: tabs **Open** / **Ended** / **Archived** with counts (a real `tablist`, arrow keys), search by room or partner name, grid `repeat(auto-fill, minmax(220px, 1fr))`, per-tab empty state. Open = not archived and `isRoomActive`; Ended = not archived and dormant.
- [ ] **Step 4:** Point `RoomScreen`'s unavailable / archived / ended states at the new view; remove the removed preference rows from Settings; delete the four old files and `RoomRow.tsx` once the lobby (Task 2) no longer imports it — until then keep `RoomRow.tsx`, changing only its view references.
- [ ] **Step 5:** Build gate. Live check: both tabs list the right rooms; a 100-character unbroken room name truncates at 1100×720; preferences and rooms saved by the previous build still load.
- [ ] **Step 6:** Commit `feat(desktop): replace the sidebar with a top bar and a My rooms grid`.

### Task 2: Lobby

**Files:** create `lib/rooms/lobby.ts`; rewrite `features/home/HomeScreen.tsx`; delete `components/room/RoomRow.tsx`.

**Interfaces — Consumes:** `RoomCard`, `NewRoomCard`, `RoomArt`. **Produces:**
- `lobbySections(rooms: RoomSummary[]): { hero: RoomSummary | null; open: RoomSummary[]; ended: RoomSummary[] }` — archived excluded; `hero` is the open room with the latest `lastActiveAt`; `open` excludes the hero; both lists sorted newest first.

- [ ] **Step 1:** Implement `lobbySections`.
- [ ] **Step 2:** Rewrite the lobby. Hero (full width, ~300px, `RoomArt` behind a black scrim on the left): room name; with two people `With {partner}` and the media name when known, primary **Watch together**; with one person "Waiting for a second person", primary **Invite** (opens the room, whose waiting screen holds the link). Rows "Open rooms" and "Earlier nights" use `RoomCard` in the same grid as My rooms, first row of each only (max 4, with **See all** to the matching tab); `NewRoomCard` closes the last row shown. With no rooms at all, the hero area is a welcome ("Movie night for two") with **New room** and **Join with link**.
- [ ] **Step 3:** Delete `RoomRow.tsx`.
- [ ] **Step 4:** Build gate. Live check with zero rooms, one waiting room, one two-person room and one ended room.
- [ ] **Step 5:** Commit `feat(desktop): add the cinema lobby`.

### Task 3: Watch screen

**Files:** create `hooks/use-video-host.ts`, `features/player/RoomTopBar.tsx`, `features/player/RoomStage.tsx`; rewrite `CinemaRoom.tsx`; modify `PlayerSurface.tsx`, `PlayerControls.tsx`, `AppShell.tsx`, `RoomScreen.tsx`, `WaitingRoom.tsx`; delete `components/room/RoomHeader.tsx`, `features/voice/VoicePanel.tsx`.

**Interfaces — Produces:**
- `useVideoHost(ref: RefObject<HTMLElement | null>, bridge: MpvBridge): { videoActive: boolean }` — exactly today's bounds/hide effects from `PlayerSurface`; attaching the host stays with the hook.
- `RoomTopBar({ room, statusText, actions }: { room: RoomSummary; statusText: string; actions?: ReactNode })`: back (to `{kind:"rooms"}`), truncated name, two initial avatars (empty seat dashed), status text with `aria-live="polite"`, `actions`, Invite popover, room menu (Copy invitation, Archive, End/Leave room, Delete).
- `RoomStage({ sync, room }: { sync: RoomSync; room: RoomSummary })`: the black video area filling the remaining height.
- `PlayerControls({ bridge, onToggleTheater, trailing }: { bridge: MpvBridge; onToggleTheater?: () => void; trailing?: ReactNode })`: seek bar on top, row below with a centred round primary play/pause (`aria-label` Play/Pause) between ±10 s; volume left; speed, track selects, subtitles, `trailing`, fullscreen right. Without `onToggleTheater` it calls `bridge.toggleFullscreen` as now.

**Status text,** first match wins (P = partner name or "your partner"): connection not open → `Reconnecting…`; no media → `Choose a film to start`; I still need the file → `Choose your copy`; my file mismatches → `Different file`; partner id not in `readyBy` → `{P} is opening their copy`; otherwise `You're both ready`.

- [ ] **Step 1:** Extract `useVideoHost`; `PlayerSurface` uses it. Build gate.
- [ ] **Step 2:** `RoomStage` starts the engine by itself, **once per mount**: when `bridge.tauri && bridge.hasSnapshot && !snapshot.running`, `await mpv.embedAttach()` **then** `bridge.startEngine()` (the host must exist before mpv starts, or video opens in its own window). A ref prevents a second automatic attempt. If a running engine is not `embedded`, restart it once the same way.
- [ ] **Step 3:** Stage states: video; no file → one button **Choose your copy** (`bridge.openFile`) with the room's file name when known; browser preview → "Open the desktop app to watch"; error (`bridge.error ?? snapshot.lastError`, or the engine not running and not `busy` after the automatic attempt) → "The player ran into a problem.", the shortened error, if any, as small secondary text, **Try again** (`clearError` + attach + `restartEngine`). The "Different file / Use my file" notice sits between top bar and video, never over it.
- [ ] **Step 4:** Rewrite `CinemaRoom`: full-height column (top bar, optional notice, stage, controls); no side panels, `SourceBar` or shortcut strip. Shortcuts keep working; their list moves into a "Keyboard shortcuts" popover button passed as `trailing`. `AppShell`/`RoomScreen` give the room view the full window with no page scroll. `WaitingRoom` uses `RoomTopBar` (status `Waiting for a second person`); remove every Voice button and `VoicePanel`.
- [ ] **Step 5:** Build gate. Live check: entering a two-person room starts the engine with no click; open the sample file; play/pause/seek/rate stay in sync both ways with the scripted partner; after killing the `mpv` process from a terminal, the error state appears with **Try again**, no new process starts by itself, and **Try again** recovers; 1100×720 has no scroll; long names truncate.
- [ ] **Step 6:** Commit `feat(desktop): rebuild the watch screen around the video`.

### Task 4: Docked chat and activity lines

**Files:** create `features/chat/ChatPanel.tsx`, `lib/rooms/activity.ts`; modify `lib/rooms/types.ts`, `stores/app-store.tsx`, `hooks/use-overlay-open.ts`, `RoomScreen.tsx`, `CinemaRoom.tsx`, `WaitingRoom.tsx`; delete `ChatDrawer.tsx`, `components/ui/Drawer.tsx`.

**Interfaces — Produces:**
- `ChatMessage.author: "you" | "partner" | "activity"`. Every message count ignores `activity`.
- `describeActivity(prev: PlaybackTimeline, next: PlaybackState, who: string): string | null` — `null` unless `next.reason === "intent"`. In order: paused changed → `{who} paused` / `{who} pressed play`; rate changed → `{who} set speed to {formatRate(rate)}`; else compare `next.anchorPosition` with `positionAt(prev, next.anchorServerTime)`: more than +2 s → `{who} skipped ahead`, less than −2 s → `{who} went back`, otherwise `null`.
- `ChatPanel({ room, onClose }: { room: RoomSummary; onClose: () => void })`: an `<aside aria-label="Chat">`, 288px, in the layout flow — no `aria-hidden`, `role="dialog"` or focus trap.

- [ ] **Step 1:** Implement `describeActivity`; in the store's `playback.state` case, when `controllerId` is set and is not mine, append the line (author `activity`, id `act-{revision}`) using the partner's display name. Never send it to the server.
- [ ] **Step 2:** Build `ChatPanel` from `ChatDrawer`'s list, composer and near-bottom scrolling: initials avatar, name (`You` / partner name), time; activity lines centred and small; `role="log"` on the list; one-line composer that keeps Enter / Shift+Enter; drop the old footnote and "Local to this window". Long unbroken messages wrap.
- [ ] **Step 3:** `RoomScreen` lays out `[content | ChatPanel]` in a row for both the watch and waiting screens; chat starts open in the watch screen; `C` and the chat button toggle it. While closed, the button shows the number of unseen partner messages (accessible name `Chat, N new`).
- [ ] **Step 4:** In `use-overlay-open.ts` drop the `aside[aria-hidden="false"]` selector.
- [ ] **Step 5:** Build gate. Live check: video stays visible and playing with chat open; messages both ways; partner pause/seek adds one line each; unread count appears and clears.
- [ ] **Step 6:** Commit `feat(desktop): dock the chat beside the video`.

### Task 5: Theater mode

**Files:** create `hooks/use-theater-mode.ts`; modify `CinemaRoom.tsx`, `RoomScreen.tsx`, `src-tauri/capabilities/default.json`.

**Interfaces — Produces:** `useTheaterMode(): { theater: boolean; toggle: () => void; exit: () => void }` — `getCurrentWindow().setFullscreen()`; leaves fullscreen on unmount.

- [ ] **Step 1:** Add `core:window:allow-set-fullscreen` to the capability; implement the hook.
- [ ] **Step 2:** `F` and the fullscreen button toggle it; `Esc` exits (ignored while a dialog or popover is open). In theater mode hide the top bar and chat; stage and controls remain. If `setFullscreen` fails, keep the normal layout and show a toast "Could not enter fullscreen."
- [ ] **Step 3:** Build gate. Live check: enter, play, exit with `Esc` and `F`; then end the room from the partner script while in theater mode and confirm the window is windowed again on My rooms.
- [ ] **Step 4:** Commit `feat(desktop): add theater mode`.

### Task 6: Invitation screen

**Files:** rewrite `features/rooms/WaitingRoom.tsx`; delete `components/room/ParticipantIndicator.tsx` and `RoomStatus.tsx` if nothing imports them.

**Interfaces — Consumes:** `RoomTopBar`, `InviteLink`, `copyInvitation`.

- [ ] **Step 1:** Centred layout: two seats (my initials, empty dashed circle), heading "Invite your person", one line "This room is just for the two of you.", primary pill **Copy invite link**, the `InviteLink` field under it, then **Open chat** (if closed) and **End room** / **Leave room**. Without an `inviteUrl`: "The invite link is only on the device that created this room." and no copy button.
- [ ] **Step 2:** Build gate. Live check: copy works; the screen turns into the watch screen when the scripted partner joins.
- [ ] **Step 3:** Commit `feat(desktop): simplify the invitation screen`.

### Task 7: First-run name and copy cleanup

**Files:** create `features/onboarding/NameGate.tsx`; modify `stores/app-store.tsx`, `App.tsx`, `SettingsScreen.tsx`, `MediaLab.tsx`; delete `components/ui/DemoBadge.tsx`.

**Interfaces — Produces (store):**
- `identityState: "loading" | "needs-name" | "ready"`
- `chooseName(name: string): Promise<{ ok: true } | { ok: false; message: string }>` — validates with the protocol's `DisplayName` (trimmed, 1–40) before calling `api.guest`.

- [ ] **Step 1:** On launch read credential `device`: present → `ready` (even offline); absent → `needs-name`. `ensureIdentity` never invents a "Guest NNNN" name again; when the server rejects a saved token, re-register with the saved display name. Concurrent submits share one `identityPromise`, so only one identity is created.
- [ ] **Step 2:** `NameGate` replaces the shell while `needs-name`: "What should we call you?", labelled input (`maxLength` 40, autofocus), "Your partner sees this name.", **Continue** (disabled while empty or in flight, relabelled **Try again** after a failure), error in `role="alert"`. The field keeps its value on failure. `loading` renders an empty black screen.
- [ ] **Step 3:** Remove stale wording: `rg -n "Sprint|[Pp]rototype|[Dd]emo|Local settings" apps/desktop/src` must return nothing except in `features/lab/` comments; rewrite each Settings row to describe what the app does today, delete rows about things that no longer exist (voice capture claims become "Voice chat is not available yet."), and drop `DemoBadge`.
- [ ] **Step 4:** Build gate. Live check: delete the `device` credential (`credential_delete` through CDP) with the API stopped, submit a name, see the error with the name kept, start the API, retry, confirm one new user row in the database.
- [ ] **Step 5:** Commit `feat(desktop): ask for a name on first run and drop prototype copy`.

### Task 8: Film frames and progress

**Files:** create `src-tauri/src/commands/art.rs`, `hooks/use-room-art.ts`; modify `commands/mod.rs`, `lib.rs`, `media/mpv.rs`, `Cargo.toml`, `lib/rooms/types.ts`, `stores/app-store.tsx`, `RoomArt.tsx`, `HomeScreen.tsx`, `CinemaRoom.tsx`.

**Interfaces — Produces:**
- Rust: `MpvManager::screenshot(&self, path: &Path) -> Result<(), MpvError>` — mpv `screenshot-to-file <path> video` with `CONTROL_TIMEOUT`; add `--screenshot-jpeg-quality=70` to the start arguments.
- Commands: `room_art_capture(room_id: String) -> Result<String, String>` (returns the data URL), `room_art_read(room_id: String) -> Result<Option<String>, String>`, `room_art_delete(room_id: String) -> Result<(), String>` (missing file is `Ok`). File: `app_data_dir()/room-art/{room_id}.jpg`; the webview never supplies a path. Files over 4 MiB are not returned.
- `fn art_file(dir: &Path, room_id: &str) -> Result<PathBuf, String>` — accepts only `rm_` followed by 1–61 ASCII alphanumerics.
- TS: `StoredRoom.progress?: { positionSec: number; durationSec: number }`, copied to `RoomSummary.progress`; store `saveProgress(roomId: string, progress): void`.
- `useRoomArt(roomId: string): string | null` and `useCaptureRoomArt(roomId: string, bridge: MpvBridge, inSync: boolean): void`.
- `remainingLabel(progress?: { positionSec: number; durationSec: number }): string | null` in `lib/rooms/lobby.ts` — `"{ceil minutes} min left"`; `null` without progress, with non-finite or non-positive duration, or when under 1 minute remains.

- [ ] **Step 1: Write the failing test** in `art.rs`:

```rust
#[test]
fn art_paths_stay_inside_the_art_directory() {
    let dir = std::path::Path::new("art");
    assert_eq!(art_file(dir, "rm_0123abcd").unwrap(), dir.join("rm_0123abcd.jpg"));
    let long = format!("rm_{}", "a".repeat(62));
    for id in ["", "rm_", "usr_0123", "rm_../x", "rm_a/b", "rm_a\\b", "rm_a.b", "C:rm_a", long.as_str()] {
        assert!(art_file(dir, id).is_err(), "{id:?} should be rejected");
    }
}
```

- [ ] **Step 2:** Run `cargo test --lib art_paths` in `apps/desktop/src-tauri`. Expected: compile error, `art_file` not found.
- [ ] **Step 3:** Implement `art_file`, the screenshot method and the three commands (base64 with the standard engine, prefix `data:image/jpeg;base64,`; create the directory on capture); register them.
- [ ] **Step 4:** `cargo test --lib`. Expected: all pass.
- [ ] **Step 5:** `useCaptureRoomArt`: only while `inSync` and the snapshot has video (`snapshot.video?.width`) — capture and `saveProgress` when playback pauses past 1 s, every 60 s while playing, and on leaving the room. Failures are silent. `useRoomArt` reads once per id through a module-level cache that capture and delete update, so cards refresh. `deleteRoom` calls `room_art_delete`.
- [ ] **Step 6:** `RoomArt` shows the image (`alt=""`, `object-cover`) when present. The lobby hero shows `remainingLabel` and a progress bar (`role="progressbar"`, labelled).
- [ ] **Step 7:** Build gate. Live check: pause the sample video, go back, the lobby shows the frame; delete the room and confirm the `.jpg` is gone; an audio-only file leaves the placeholder with no error; rooms stored without `progress` show no bar.
- [ ] **Step 8:** Commit `feat(desktop): show film frames captured on this device`.

### Task 9: Whole-app pass

- [ ] **Step 1:** At 1100×720 and 1280×768 screenshot lobby, My rooms, invitation, watch (chat open and closed), theater, NameGate, dialogs, Settings. Fix overflow and leftovers.
- [ ] **Step 2:** Keyboard only: reach and activate every control on the lobby, My rooms and watch screens; focus is always visible; with reduced motion on, cards do not scale.
- [ ] **Step 3:** Full regression with the scripted partner: create, join by link, sync, chat, end, archive, restore, delete.
- [ ] **Step 4:** Build gate, `npx --yes pnpm@12.18.0 -r test`, `cargo test --lib`; update the UI description in `README.md` / `docs/architecture.md` if they describe the old screens.
- [ ] **Step 5:** Commit `fix(desktop): polish the lobby redesign`.
