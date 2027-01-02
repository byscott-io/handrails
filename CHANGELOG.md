# Changelog

## 0.2.2 (2027-01-02)

- The sandbox sweep carries on when one sandbox cannot be cleaned up (a row
  the host made outside a request, still pointing at its user, say). Before,
  the error ended the whole sweep: no other sandbox expired and the pool never
  refilled. The failure is reported through `Rails.error` and retried next
  sweep.
- `SandboxLaunch` reuses the sandbox a visitor is already in, through the
  host's new `useInSandbox` hook (default false, so nothing changes until a
  host sets it). No second claim, account or rate-limit count.
- `setPendingDemo` is exported, for a host that opens a demo its own way.
- `SandboxBanner` reports the demo it plays in its demo.* events. A reused
  sandbox playing a second demo reported none of its steps, because events
  were filtered on the demo the sandbox was first claimed with.

## 0.2.1 (2027-01-01)

- Spanish and French. handrails' own wording (src/defaults.es.js,
  defaults.fr.js) and the engine's messages (config/locales) in both. The
  browser wording follows the page's `<html lang>`, or the host's new
  `locale` setting; a language it lacks reads English. Nothing to change
  for an app whose host `t()` already supplies the wording.

## 0.2.0 (2027-01-01)

- Sandboxes (docs/SANDBOXES.md): throwaway demo accounts for marketing
  tours. A warm pool of ready ones, claimed by one visitor each; expiry at
  midnight on a day the visitor chooses, never sooner than an hour after
  their last visit and never past a cap; exact cleanup of every record
  created in one; demo data from a YAML file with rows linked by ref and
  relative dates; an emailed link back in; demo.* events with no user or
  account id.
- In the browser: `SandboxLaunch` (a marketing page's button: claim, sign
  in, go to the app) and `SandboxBanner` (the demo bar, with its expiry date
  picker, "Email me this demo", sign-up link, and the welcome dialog that
  waits for the data before starting the demo tour). demo.step,
  demo.finished and demo.signup_clicked through the host's `onDemoEvent`.
- `subscribeTourEvents(listener)`: every tour event, without threading
  `onEvent` through the provider.

## 0.1.2 (2026-12-31)

- The step card keeps clear of everything the step lights (its highlight
  elements as well as its target), so it no longer covers a menu the step
  opened and lit.

## 0.1.1 (2026-12-31)

- A press on the tour overlay, spotlight ring or card no longer reaches the
  app's document listeners, so it cannot close a menu a demo opened.

## 0.1.0 (2026-12-31)

First release: guided tours, moved out of a private UI library into their own
packages.

- React: `TourProvider`, demo and hands-on modes, `HelpMenu`, `TourMenu`,
  `TourResumeChip`, the keep-or-undo review, `checkTours`, and
  `configureTourHost` to fit it to an app.
- Rails engine: stored tours with `handrails:tours:seed`, per-role filtering,
  marking what a tour created or changed, and Polly narration with
  `handrails:tours:narrate`.
- A record edited since the tour is only undone when the person confirms it.
