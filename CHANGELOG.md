# Changelog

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
