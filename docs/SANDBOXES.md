# Sandboxes: demo accounts for marketing tours

A marketing tour shows a visitor your app's best features before they have an
account. handrails gives each visitor a **sandbox**: a throwaway account,
filled with demo data, that they are signed into at once. It is the real app,
so they can watch a tour and then try things. Because every sandbox belongs to
one visitor, nothing they change can reach anyone else.

```
building ──> ready ──> claimed ──> expired
     └──> failed
```

- **A warm pool.** Sandboxes are built ahead, so a visitor is in with no wait.
  Each claim starts a replacement. The pool keeps at least `pool_min` ready,
  adds more as claims pick up, and never exceeds `pool_max`.
- **An empty pool still works.** The account is made in the request, so the
  visitor is signed in at once, and its data loads in a job. The browser shows
  a "setting up" screen until the sandbox reports `ready`.
- **Expiry follows the visitor.** A sandbox lasts until midnight (the
  visitor's time) on the day they choose, today unless they pick another day.
  It never ends sooner than `idle_grace` after their last visit, and never
  later than `max_days` after they first opened it.
- **Exact cleanup.** Every record created in a sandbox, by its data or by the
  visitor, is noted. When the sandbox expires those records are deleted,
  newest first, and then its account. Nothing depends on your models'
  `dependent:` chains.

## Setting it up

```sh
bin/rails handrails:install:migrations db:migrate
```

```ruby
# config/initializers/handrails.rb
Handrails.configure do |config|
  # Required: make the empty account and the user the visitor becomes.
  config.sandbox.create_account = lambda do |sandbox|
    account = Account.create!(name: "Demo", sandbox: true)
    user = User.create!(name: "You", email: "demo-#{sandbox.id}@example.invalid")
    account.memberships.create!(user: user, role: "owner")
    { user: user, container: account }
  end

  # Required, evaluated in the controller: sign the visitor in, for as long
  # as the sandbox lasts.
  config.sandbox.sign_in = ->(user, sandbox) { start_session(user, expires_at: sandbox.expires_at) }

  # Optional:
  config.sandbox.sandbox_container = ->(account) { account.sandbox? } # saves a query per request
  config.sandbox.on_event = ->(name, props) { Analytics.track(name, props) }
  config.sandbox.on_email_link = ->(sandbox, email, url) { DemoMailer.link(email, url).deliver_later }
end
```

Include `Handrails::Tracking` in your API base controller, after
authentication. It is what notes the records a visitor creates and counts
their visits:

```ruby
class Api::BaseController < ApplicationController
  include Handrails::Tracking
end
```

Schedule the sweep every few minutes. It deletes expired sandboxes, removes
stale and failed ones, and keeps the pool full:

```yaml
# config/recurring.yml (Solid Queue), or your scheduler's equivalent
handrails_sandbox_sweep:
  class: Handrails::SandboxSweepJob
  schedule: every 5 minutes
```

### Settings

| Setting | Default | |
|---|---|---|
| `create_account` | none | `(sandbox) -> { user:, container: }` |
| `sign_in` | none | in the controller, `(user, sandbox)` |
| `destroy_account` | destroys both | `(user, container)`, run after the sandbox's records are gone |
| `sandbox_container` | looks it up | `(container) -> bool` |
| `data_path` | `db/sandbox.yml` | the demo data |
| `container_attribute` | `:account` | set on every loaded record that has it |
| `pool_min` / `pool_max` | 3 / 20 | |
| `idle_grace` | 1 hour | |
| `max_days` | 7 | |
| `touch_every` | 5 minutes | how often a visit is written |
| `rate_limit` | 10 an hour | per visitor address, for claiming and emailing (Rails 7.2+) |
| `on_event` | none | `(name, props)` |
| `on_email_link` | none | in the controller, `(sandbox, email, url)`; without it there is no email button |
| `after_open_path` | `/` | where the emailed link lands |

## Demo data

One YAML file describes what every sandbox starts with. Top-level keys are
model names, loaded in file order. Give a row a `ref:` name, and later rows
can link to it by that name:

```yaml
_shared: &member          # a key starting with _ is skipped: a home for anchors
  joined_on: -1y

Tag:
  - ref: youth
    name: Youth

Person:
  - ref: jane
    <<: *member
    name: Jane Carter
    tags: [youth]          # has_many: a list of refs
  - ref: sam
    name: Sam Ortiz
    joined_on: -30d

Note:
  - person: jane           # belongs_to: one ref
    author: $user          # the visitor; $account is their account
    body: |
      Visited after surgery. Meals arranged through Friday.
    created_at: -3d@09:30  # three days before the build, at 9:30
    photo: { file: db/sandbox/photo.jpg }   # an Active Storage attachment
```

- **Links** are by `ref:`, and a row may only link to rows above it. YAML's
  own anchors (`&` / `*`) copy values; they are for repeated attributes, not
  links to records.
- **Relative times** are `now`, `today`, or a signed amount with a unit
  (`m`inutes, `h`ours, `d`ays, `w`eeks, `y`ears), optionally `@HH:MM`. A date
  column gets the date. They are counted from when the sandbox is built, so a
  demo never looks stale.
- **The account** is set on every record that has `container_attribute`,
  unless the row sets it.
- **Rows go through your models,** so validations and callbacks run. A
  sandbox account should therefore send no mail and call no outside service;
  that guard belongs in your app.
- **All or nothing.** A row that fails rolls back the whole load, and the
  error names the model and row number (`Person #3: Name can't be blank`).

Prove the file loads, in CI or by hand:

```sh
bin/rails handrails:sandbox:check
```

The pool records a fingerprint of the file and the database schema. After a
deploy that changes either, unclaimed sandboxes built from the old ones are
discarded and rebuilt.

## The endpoints

All of them are under the engine's mount point.

| | |
|---|---|
| `POST /sandboxes` `{ demo, visitor_id, time_zone }` | claim one and sign in; `status` is `ready`, or `building` while an empty pool catches up |
| `GET /sandbox` | the signed-in visitor's sandbox: status, `expires_at`, `keep_until`, `max_keep_date`, `time_zone`, `email_link` |
| `PATCH /sandbox` `{ keep_until }` | keep it to a day, from today up to `max_keep_date` |
| `POST /sandbox/email_link` `{ email }` | sends a link back in, through `on_email_link` |
| `GET /sandboxes/open?token=` | the emailed link: signs in and redirects |

Claiming is a POST, so a crawler following a launch link never takes a
sandbox. Keep your launch pages out of search indexes too.

## Events

`on_event` receives `demo.launched` (with `from_pool`), `demo.returned`,
`demo.link_emailed` and `demo.expired`. Their properties are `sandbox_id`,
`demo` and `visitor_id`, and never the sandbox's user or account id: an
analytics tool would count a visitor with those as identified, when all they
have done is watch a demo. An emailed link is the moment a visitor gives
their address, so that is the place to record a lead.
