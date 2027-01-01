# Working in handrails

- The tour code reaches the app around it only through `src/host.js`:
  wording, who is signed in, server calls, progress, help search, error
  reporting and the Modal/Dropdown widgets. No other file imports app code;
  `host.test.jsx` fails if one does. Add a host hook rather than an import.
- Every user-visible string goes through the host's `t(key)`, with an English
  default in `src/defaults.js`. No literals in components.
- Every string exists in every language: a key added to `src/defaults.js`
  or `config/locales/handrails.en.yml` goes into the `.es` and `.fr`
  files in the same change. `locales.test.js` and `locale_parity_spec.rb`
  fail otherwise, because at runtime English would fill the gap silently.
- Styling is `src/handrails.css`: plain CSS on `--handrails-*` custom
  properties, so an app needs no CSS build and can theme it by setting them.
  The components use a small set of utility class names, all defined in that
  file and scoped to `[data-handrails]` so they never touch the app. A new
  class needs its rule there too, and the element a `data-handrails`
  ancestor (each component's outer element has one).
- Tours must work on an app that is not built for them: they find elements by
  `data-tour` markers, never by an app's class names or DOM shape.
- One version for gem and npm (`VERSION`); bump both together.
