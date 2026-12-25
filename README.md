# GRAND IETF AUTO: RFC City

*Open world. Open standards.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Sponsor](https://img.shields.io/badge/Sponsor-thevot-ea4aaa?logo=github-sponsors)](https://github.com/sponsors/thevot)
[![CI](https://github.com/thevot/grand-ietf-auto/actions/workflows/ci.yml/badge.svg)](https://github.com/thevot/grand-ietf-auto/actions/workflows/ci.yml)

> **You MUST follow the rules. You SHOULD behave. You MAY cause chaos.**

**GRAND IETF AUTO: RFC City** is a fast, free, open-source 2D top-down arcade sandbox inspired by *GTA 1 / GTA 2* where Internet concepts, IETF culture, and real RFCs become cars, buildings, city events, missions, and absurd situations — all running 100% locally in your browser with zero accounts, zero tracking, and zero backend.

## Screenshots

![GRAND IETF AUTO: RFC City Main Menu](docs/screenshots/01-main-menu.png)

| Gameplay at `127.0.0.1` | Driving & Pursuit |
| :---: | :---: |
| ![Gameplay at Spawn](docs/screenshots/02-gameplay-spawn.png) | ![Driving TCP Classic](docs/screenshots/03-driving-pursuit.png) |
| **Tactical City Map (`M`)** | **RFC Dex (`TAB`)** |
| ![Full Tactical Map](docs/screenshots/04-tactical-map.png) | ![RFC Dex](docs/screenshots/05-rfc-dex.png) |

## Highlights

- **Open World (`5200 × 3900` · 10 Themed Zones):** Explore *Localhost (`127.0.0.1`)*, *DNS Square*, *Downtown Core*, *Port 80 Harbor*, *Transport District* (`503 Garage` + `RFC Tunnel`), *Packet Park* (pond, wooden footbridges, pigeons & `418 Café`), *IETF Campus*, *BGP Cargo Port*, *Loopback Heights*, and *SYN-ACK Beach* along a continuous East & South coastline with piers, moored boats, and foam waves.
- **GTA 1-Style 3D Perspective Buildings:** Overhead 1-point perspective projection with multi-floor reflective windows, cast shadows, parapet rooftops, and backface culling.
- **4 Distinct Protocol Vehicles:** *TCP Classic* (balanced), *UDP Buggy* (tail-happy drifter), *QUIC GT* (zero-RTT supercar), and *Packet Van* (heavy tank) — all drivable or hijackable from live traffic that avoids driving into the ocean.
- **Classic Controls + Modern QoL:** GTA 1 `tank` controls on foot (with an optional `SCREEN-RELATIVE` toggle in Settings), `SHIFT` sprint with stamina, `SPACE` jump & persistent car-roof surfing, `Q` melee punch on foot, `H` horn while driving, dual headlights & brake lights, car sinking & on-foot swimming, and remappable keys.
- **Smart GPS Navigator:** Dijkstra-powered routing (`NavigationRouter`) with alley, tunnel, and hazard detours, zoomed live minimap (`● GPS`), turn-by-turn HUD banner, and full-city route overlay on `[M]`.
- **16 Missions & Packet Courier Jobs:** 14 main Internet-Draft missions (`MISSION 001`–`014`) + 2 repeatable side jobs using BCP 14 (`MUST` / `SHOULD` / `MAY`) objectives, ringing phone booths, a `Dispatcher` pager, and variable-TTL `Packet Courier` runs.
- **Progression & Economy:** Standards Track ranks (*Individual Draft* → *WG Draft* → *Proposed Standard* → *Internet Standard*), Errata (`Reported` / `Verified` +25% bonus), `503 Garage` Tuning Shop (`TLS ARMOR`, `JUMBO FRAMES`, `BBR ENGINE`), and `Proxy Wash` (`$60/star`).
- **Education Without Lectures:** Collectible **RFC Dex (`TAB`)** with **16 authentic RFCs** and direct `rfc-editor.org` links, **Achievements**, **Cheat Codes** (`` ` `` console), and **3 Procedural Web Audio Radio Stations (`R`)**.

## Controls

| Key | Action |
| :--- | :--- |
| `↑ / ↓` or `W / S` | Walk forward/back (on foot) · Accelerate/Reverse (driving) |
| `← / →` or `A / D` | Turn character (GTA 1 tank mode) · Steer vehicle |
| `SHIFT` | Sprint on foot (uses stamina) |
| `SPACE` | Jump / car-roof surfing (on foot) · Handbrake / Drift (driving) |
| `Q` / Left Click | Punch melee (on foot) |
| `F` or `ENTER` | Enter / exit nearest vehicle |
| `E` | Interact (Home, DNS Kiosk, 418 Café, 56K Phone Booths, 503 Garage, Proxy Wash, Courier Depot, NPCs) |
| `J` | Open Internet-Draft Mission Board |
| `TAB` | Open RFC Dex & Achievements while playing (`↑/↓` browse, `←/→` tabs, `ESC` closes) |
| `` ` ``, `~` or `\` | Open Cheat Console (type `HELP`) |
| `R` | Cycle Radio (`QUIC Radio`, `Legacy 56K`, `RFC FM`, `OFF`) |
| `M` | Toggle Full Tactical City Map |
| `H` / `Y` | Horn / Roadside repair (car stopped, $10–60; `FIX` button on touch screens) |
| `ESC` | Pause Menu & Settings / Accessibility |

Every key except `ESC` can be changed in **Settings → Keys**, two per action, and the on-screen hints follow your choice. `\` is the key left of `1` on Italian keyboards.

On touch screens the joystick shows where to go, on foot and at the wheel. In a car a gentle push drives slowly, a push behind it turns the car round, and `DRIFT` is the handbrake.

## Quick Start

```bash
git clone https://github.com/thevot/grand-ietf-auto.git
cd grand-ietf-auto
npm install
npm run dev
```

Open `http://localhost:5173/` and click **`▶ ENTER RFC CITY`**.

### Build & Tests

```bash
npm test        # Run full Vitest suite + Zod content validation (200+ tests)
npm run test:e2e # Browser tests in your installed Google Chrome
npm run build   # Strict TypeScript check + static production bundle in dist/
npm run preview # Preview the production build locally
```

## Architecture

- **Decoupled Event-Driven Core:** `WorldScene` (Phaser 3 + Matter.js) emits typed events on `EventBus`. Pure TypeScript systems (`WantedSystem`, `ChaosSystem`, `EconomySystem`, `MissionEngine`, `CourierJobSystem`, `DispatcherSystem`, `NavigationRouter`, `RfcDexSystem`, `AchievementSystem`, `CheatEngine`, `SpontaneousEventSystem`) have zero Phaser dependencies and are unit-tested with Vitest.
- **Data-Driven Content:** Vehicles, RFCs, missions, dialogues, and achievements live in `content/*.json` and are validated against strict `Zod` schemas.
- **Client-Side Safety:** Strict Content Security Policy, zero `innerHTML`/`eval`, versioned Zod-validated `LocalStorage` persistence, and accessibility settings (`Reduced Motion`, separate SFX/Radio volumes, `tank` vs `screen-relative` on-foot toggle).

## Contributing

Contributions are warmly welcomed! You can add new missions, RFC entries, dialogues, or vehicles via JSON without touching the core engine. See [CONTRIBUTING.md](./CONTRIBUTING.md) and submit ideas via the **Request for Chaos** issue template.

## Support the Project

*GRAND IETF AUTO: RFC City* is created and maintained by **[thevot](https://github.com/thevot)** as a free, open-source project. If you enjoy it or find it useful, consider supporting its development:

- **GitHub Sponsors:** [github.com/sponsors/thevot](https://github.com/sponsors/thevot)

## Disclaimer

*GRAND IETF AUTO: RFC City* is an independent, unofficial open-source parody and educational tribute. It is not affiliated with, endorsed by, or sponsored by the IETF, the IETF Trust, or Rockstar Games. All code, procedural pixel art, and synthesized audio are original.

## License

MIT — see [LICENSE](./LICENSE).
