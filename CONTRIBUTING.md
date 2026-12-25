# Contributing to GRAND IETF AUTO: RFC City

*Rough consensus, running code, and reckless driving!*

Thank you for helping grow **RFC City**! The project is intentionally data-driven so developers, technical writers, artists, and IETF Hackathon participants can add new missions, RFC entries, dialogues, or vehicles **without needing to modify the core engine**.

## Adding Content via JSON (No Engine Code Required)

All JSON files under `content/` are strictly validated at test time by `Zod` schemas in `src/schemas/`:

1. **Add a Mission (`content/missions.json`):**
   - Follow `MissionSpecSchema` in `src/schemas/mission.ts`.
   - Currently includes **16 missions** (14 main campaign + 2 repeatable side jobs).
   - Every mission **MUST** include at least one `MUST` objective, **SHOULD** include a `SHOULD` recommendation, and **MAY** include an optional `MAY` objective.
   - Stick to the golden rule: *a mission must be fun even if the player has never read the RFC*.
2. **Add an RFC Entry (`content/rfcs.json`):**
   - Follow `RfcEntrySchema` in `src/schemas/rfc.ts`.
   - Currently includes **16 authentic RFC entries**.
   - Use accurate real-world metadata (`Internet Standard`, `BCP`, `Informational`, `Experimental`, or `April 1st Humor`).
   - All URLs **MUST** point directly to `https://www.rfc-editor.org/rfc/rfcXXXX`.
3. **Add Dialogues (`content/dialogues.json`), Achievements (`content/achievements.json`), or Vehicles (`content/vehicles.json`):**
   - Validate your changes by running `npm test` and `npm run build`.

## Submitting a Proposal: Request for Chaos (`RFC-C-XXX`)

Have an idea for a new mechanic, city event, cheat code, or district? Open a GitHub Issue using the **Request for Chaos** template (`.github/ISSUE_TEMPLATE/request-for-chaos.md`) and classify your requirements using BCP 14 (`MUST`, `SHOULD`, `MAY`).

## Community & Content Guidelines

- **Inclusive humor:** Celebrate open standards and network quirks; no personal attacks against real IETF participants or individuals.
- **Technical accuracy:** Keep RFC numbers, titles, status categories, and short explanations factually correct even when the in-game metaphor is absurd.
- **Original assets only:** Do not submit copyrighted sprites, music, logos, or trademarks.
- **Verify locally before opening a PR:**
  ```bash
  npm test
  npm run build
  npm run test:e2e   # needs Google Chrome installed
  ```

## Supporting the Project

If you enjoy **RFC City**, you can support its maintainer on [GitHub Sponsors](https://github.com/sponsors/thevot).
