# Working on Kickstart

* Read `plan.md` first. It records what the app is, every design decision, and why. Update it when a decision changes.
* Record every new or changed decision as a row in `decisions.md`, naming the `plan.md` section that holds it.
* When Nanya gives feedback, commit the current state BEFORE acting on it, so any change is easy to revert. Push to `origin main`.
* UI copy and docs: no em dashes, avoid hyphens, plain sentence case.
* The tray rollover rules and each tray card's exits (`rollover`, `trayExits`) live in `src/lib/rollover.ts` and are unit tested. Keep the tests in step with any rule change.
* Verify with `npm test` and `npm run build` before committing.
