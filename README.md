# handrails

Guided tours for Rails + React apps. One tour definition plays two ways:

- **Demo**: the tour runs itself. It highlights each part of the screen,
  clicks and types for the person, and can narrate each step.
- **Hands-on**: the person does each step for real, in their own account,
  while the tour points the way and waits for them.

Tours find elements by `data-tour` markers, so they keep working when your
markup and class names change. A step is done when something real happens (a
route change, a request finishing, an element appearing), never on a timer.

The Rails engine stores tours, serves each person the ones their roles allow,
voices narration, and marks what a tour created or changed. Afterwards the
person can keep it, delete it or put it back.

Two packages, one version:

| Package | Install |
|---------|---------|
| `@byscott-io/handrails` (React) | `npm install @byscott-io/handrails` |
| `handrails` (Rails engine) | `gem "handrails"` |

The React package works on its own, with tours passed in as props. The engine
adds stored tours, per-role filtering, keep-or-undo and narration.

## React

```jsx
import '@byscott-io/handrails/handrails.css';
import { TourProvider, HelpMenu } from '@byscott-io/handrails';

const tours = [{
  key: 'first_goal',
  title: 'Create your first goal',
  steps: [
    { id: 'welcome', title: 'Welcome', body: 'A quick look around.', placement: 'center' },
    { id: 'new', route: '/goals', target: 'new-goal', action: { type: 'click' },
      doneWhen: { appears: 'goal-name' }, title: 'New goal', body: 'Start here.' },
    { id: 'name', target: 'goal-name', action: { type: 'type', value: 'Grow revenue' },
      title: 'Name it', body: 'Give it a name.' },
  ],
}];

<BrowserRouter>
  <TourProvider tours={tours} handsOn>
    <HelpMenu docs={false} />
    <App />
  </TourProvider>
</BrowserRouter>
```

Mark the elements a tour points at with `data-tour="new-goal"`. `HelpMenu` is
a "?" menu that lists the tours and lets the person start or continue one;
`TourMenu` and `TourResumeChip` are smaller pieces of the same thing.

The tour definition format (targets, actions, `doneWhen`, roles, demo
overrides) is in [docs/TOURS.md](https://github.com/byscott-io/handrails/blob/master/docs/TOURS.md).

### Fitting it to your app

`configureTourHost({ ... })`, called once before the first render, replaces
any part of what handrails assumes about the app around it:

| Key | Default |
|-----|---------|
| `useTerm` | English wording; a hook returning `t(key, vars)` for your i18n |
| `useIdentity` | nobody signed in; a hook returning `{ userId, containerId }` |
| `basePath` | `/handrails`, where the engine is mounted |
| `header` | `X-Handrails-Tour` |
| `storagePrefix` | `handrails`, for localStorage keys |
| `loadTours`, `records` | `fetch` calls to the engine |
| `loadSetting`, `saveSetting` | progress kept in the browser only |
| `searchHelp` | none; `async (q) => [{ name, href, path, snippet }]` adds help search |
| `reportError` | nothing; `(error, context)` |
| `Modal`, `Dropdown` | the package's own; pass your design system's |

### Styling

`handrails.css` is plain CSS, with no build step. Theme it by setting the
`--handrails-*` custom properties on `:root`, and again under your dark-mode
selector:

```css
:root { --handrails-accent: #0f766e; --handrails-spotlight: #0f766e; }
.dark { --handrails-surface: #1f2937; --handrails-fg: #f3f4f6; }
```

Everything is scoped to `[data-handrails]`, so none of it touches your page.

## Rails

```ruby
# Gemfile
gem "handrails"
```

```sh
bin/rails handrails:install:migrations db:migrate
```

```ruby
# config/routes.rb
mount Handrails::Engine, at: "/handrails"

# config/initializers/handrails.rb
Handrails.configure do |config|
  config.parent_controller = "ApplicationController" # its authentication runs first
  config.current_user = -> { current_user }          # evaluated in the controller
  config.current_container = -> { current_account }  # optional: the account a person works in
  config.roles_for = ->(user, account) { [user.role] } # for role-specific tours and steps
end
```

Write tours in `config/tours.yml`, in the same format as the React props.
Titles and bodies are plain text, or wording keys that the browser translates
through your `useTerm`; the seed refuses a key with no I18n entry. Then:

```sh
bin/rails handrails:tours:seed   # idempotent: an unchanged tour is not written
```

Run it on every deploy, so a changed tour reaches production.

### Keep or undo what a tour made

Include the tracking concern in the controllers a tour's requests reach,
after your authentication:

```ruby
class Api::BaseController < ApplicationController
  include Handrails::Tracking
end
```

While a tour runs, the browser tags each request with the tour header. Records
those requests create or change are marked. Give `TourProvider` the
`reviewRecords` prop, and at the end of a tour the person sees what it made,
and keeps it, deletes it, or puts a change back. A record edited since the
tour is only undone when the person confirms it.

Other settings: `capture_exclude` (models never marked), `can_destroy` and
`can_revert` (who may undo what), `label` (how a record is named), `header`,
and `source_path`.

### Narration

Demo steps can be voiced. Give a step `narration:` (a wording key with a
fuller script than its card) and set:

```ruby
config.narration = { bucket: "my-tour-audio", region: "us-east-1",
                     prefix: "tours", voice: "Joanna", engine: "neural" }
```

`bin/rails handrails:tours:narrate` voices each script once with Amazon Polly
and stores it in S3, at a path made from the words. Changed wording gets a new
recording, and unchanged wording is never paid for twice. Add `aws-sdk-polly`
and `aws-sdk-s3` to your Gemfile. Use `DRY_RUN=1` to count the characters
first.

### Demo accounts for marketing tours

A visitor with no account can be signed into a **sandbox**: a throwaway
account with demo data, built ahead in a warm pool and deleted when it
expires. It is the real app, so they can watch a tour and then try it. The
demo data is one YAML file whose rows link to each other by name.
`SandboxLaunch` is the button on a marketing page, and `SandboxBanner` is
the demo bar inside the app. See
[docs/SANDBOXES.md](https://github.com/byscott-io/handrails/blob/master/docs/SANDBOXES.md).

## Languages

handrails ships English, Spanish and French. The browser wording follows the
page's `<html lang>` (`es-MX` reads Spanish); set `configureTourHost({ locale: 'fr' })`
to choose it yourself, and a language handrails lacks reads English. A host
`t()` that knows a key always wins. The engine's messages use Rails' I18n.

## License

MIT
