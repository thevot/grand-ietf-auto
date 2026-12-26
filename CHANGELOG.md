# Changelog

All notable changes to **GRAND IETF AUTO: RFC City** are documented in this file.

## [0.2.2] - 2026-12-26

### Added
- **Icon:** the browser tab and the home screen now show a little TCP Classic.
- **Link previews:** sharing the game's address shows its name, a short description and a picture of the city.

## [0.2.1] - 2026-12-25

### Changed
- **Driving on touch screens:** the joystick now shows where to go, as it does on foot, instead of standing in for the arrow keys. A gentle push drives slowly, the car slows by itself for sharp corners, and a push behind it turns the car round. `DRIFT` is still the handbrake, and keyboard driving is unchanged.

## [0.2.0] - 2026-12-25

Existing saves carry over.

### Added
- **Key remapping:** Settings → Keys gives every action two keys (`ESC` stays fixed) and the on-screen hints follow your choice. The cheat console also opens with `\`, the key left of `1` on Italian keyboards.
- **Cheat codes:** `LOOPBACK`, `LEGACY`, `MAYHEM`, `RUNNINGCODE` and `NOHATS`.
- **Roadside repair:** stop the car and press `Y` (on a touch screen, tap `FIX`) to repair it for $10–60, or get a free patch when you are broke.
- **Horn:** passers-by step out of the way.
- **Swimming:** staying in the water drains stamina first, then health.
- **Browser tests:** Playwright drives the game in an installed Chrome, locally and in CI.

### Changed
- **Police:** pressure grows with the Wanted stars, reinforcements arrive from off screen, and pursuers that cannot see you follow the streets.
- **City events** come in random order, never the same one twice in a row.
- **Sand** slows cars a little.
- **Keys:** `Q` punches and `H` honks (`CTRL` is gone, because `CTRL`+`W` closed the tab); `TAB` opens the RFC Dex only while playing.

### Fixed
- On slow machines (under 15 frames per second) the player and the cars could stay frozen in place for good.
- On slow machines one key press could act twice, for instance getting into a car and straight out again.
- On slower devices physics keeps pace with the game: cars no longer lose speed faster than they move, and the city runs at real speed down to 20 frames per second.
- A damaged save no longer erases progress: what can be read is kept, the original is backed up and the title screen says so.
- Keys no longer stick after a window opens, and `Enter`, `Space` and the arrows work inside windows.
- MAP and MENU stay visible on narrow phones.
- Cheats that change the game now block every record, combo and escape included.
- Resetting progress no longer unlocks the `127.0.0.1` trophy.
- Wrecked cars no longer creep backwards, and stuck police cars back out properly.
- The sea no longer shows seams between blocks.

### Accessibility
- Screen readers announce messages instead of every HUD refresh.
- Windows are dialogs that keep focus inside and give it back on closing; icon buttons are labelled.
- Menus can be pinch-zoomed.

## [0.1.0] - 2026-12-21 (Public Beta)

Initial open-source public release.

### Added
- **Open World (`5200 × 3900`):** 10 themed zones with a continuous East & South ocean coastline, piers, buoys, foam waves, moored boats, and roadblocks at map edges.
- **3D Perspective Buildings:** Overhead GTA 1-style 1-point perspective projection with reflective windows, cast shadows, and rooftops.
- **Vehicles & Controls:** 4 differentiated vehicles (*TCP Classic*, *UDP Buggy*, *QUIC GT*, *Packet Van*), GTA 1 `tank` on-foot controls (plus optional `screen-relative` mode), `SHIFT` sprint with stamina, `SPACE` jump & car-roof surfing, `CTRL` melee punch & horn, dual headlights & brake lights, car sinking, on-foot swimming, and traffic water avoidance.
- **GPS Navigator:** Dijkstra routing with alley, tunnel, and hazard detours, zoomed minimap, turn-by-turn HUD bar, and full map route overlay (`[M]`).
- **Campaign & Progression:** 16 BCP 14 missions (14 main + 2 repeatable side jobs), 16 authentic RFCs in the RFC Dex (`[TAB]`), ringing phone booths, `Dispatcher` pager, `Packet Courier` jobs with variable TTLs, Standards Track ranks, Errata bonuses, `503 Garage` Tuning Shop, and `Proxy Wash`.
- **Audio & Extras:** 3 procedural Web Audio radio stations (`[R]`), cheat console (`` ` ``), achievements, local Zod-validated saves, and accessibility settings.
- **Author & Sponsorship:** Added maintainer credits and GitHub Sponsors link (`https://github.com/sponsors/thevot`).
