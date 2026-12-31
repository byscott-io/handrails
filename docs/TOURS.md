# Writing tours

A tour is a list of steps. The same definition is given to `TourProvider` as
props or stored in `config/tours.yml` and served by the Rails engine; YAML
can hold anything here except functions. Setting up the packages is in the
[README](../README.md).


```js
export const goalsTour = {
  key: 'goals',                        // stable: progress is saved under it
  title: 'tours.goals.title',          // term keys, like all text
  description: 'tours.goals.description',
  steps: [
    { id: 'intro', title: 'tours.goals.intro_title', body: 'tours.goals.intro_body' },
    {
      id: 'open',
      route: '/goals',                 // navigated to if not already there
      target: { role: 'button', name: 'Add goal' },
      action: { type: 'click' },
      title: 'tours.goals.open',
    },
    {
      id: 'name',
      target: { label: 'Goal name' },
      action: { type: 'type', value: 'Grow revenue' },  // what the demo types
      saveAs: 'goalName',              // whatever was typed, hands-on or demo
      resumeFrom: 'open',              // when continued here, back up to the step that opens the modal
      title: 'tours.goals.name',
    },
    {
      id: 'save',
      target: { role: 'button', name: 'Save' },
      action: { type: 'click' },       // demo: Next presses Save
      doneWhen: { request: { method: 'POST', path: '/api/goals' } },
      saveFrom: { goalId: 'goal.id' }, // the new record's id, from the save's response
      title: 'tours.goals.save',
    },
    { id: 'row', target: { tour: 'goal-row', id: '{{goalId}}' }, title: 'tours.goals.row' },
  ],
};
```

Give every step an `id`. Progress is saved by index, but `resumeFrom` and
events use ids.

### Finding elements: locators

Most steps need **no change to the app's components**. A locator finds an
element the way a person reads the screen:

| Locator | Finds |
|---|---|
| `'goal-name'` | a `data-tour` marker; failing that, a field's `name`, then an element `id` |
| `{ role: 'button', name: 'Save' }` | role plus accessible name (string or RegExp) |
| `{ label: 'Goal name' }` | the control a label names |
| `{ term: 'goals.add', role? }` | the element showing that term's **current** wording, so an account's renamed label still matches |
| `{ text: 'Add goal' }` | the innermost element with that text |
| `{ field: 'title' }`, `{ placeholder }`, `{ testId }`, `{ css }` | as named |
| `{ tour: 'goal-row' }` | `data-tour` markers (may match several) |
| `(ctx) => element(s)` | anything else |

Narrowing, which works with any of the above:
- **`nth: 2` / `nth: -1`:** by position; negative counts from the end.
- **`id: 42`:** matches `data-tour-id`, for rows rendered in a loop (`<tr data-tour="goal-row" data-tour-id={goal.id}>`).
- **`hasText: 'Grow revenue'`:** matches that contain the text.
- **`has: <locator>`:** matches that contain another match.
- **`within: <locator>`:** searches inside the first match of another locator.

Strings may use `{{var}}`, filled from the run's variables:

- **`saveAs: 'name'`** keeps what was typed into the step's field.
- **`saveFrom: { goalId: 'goal.id' }`** keeps values from the JSON response of
  the request the step's `doneWhen` waited for: a dotted path, or
  `(body) => value`. Only writes' responses are kept, never a GET's.

To find "the row you just made", use the id: `{ tour: 'goal-row', id: '{{goalId}}' }`
matches `data-tour-id`. A title can be shared by earlier runs or real
records; an id can't.

Prefer role/label/term. Add a `data-tour` marker only where nothing on screen
identifies the element. A marker never changes how a component behaves.

`target` may be an array: every match is spotlit and usable. `highlight` adds
more spotlit elements that are not the target.

### Actions (what the step is)

| `action` | Hands-on | Demo |
|---|---|---|
| none | the person reads, then presses Next | the same |
| `{ type: 'type', value }` | the person types, then presses Next | typed for them, letter by letter |
| `{ type: 'select', value }` | the person picks (or keeps what's there), then presses Next | picked for them (native `<select>`) |
| `{ type: 'toggle', value: true }` | the person ticks it, then presses Next | ticked for them |
| `{ type: 'click' }` | the person clicks it, **or presses Next, which clicks it** | **Next clicks it** |
| `{ type: 'sequence', steps: [...] }` | the person does it | each sub-action in turn (a custom dropdown: click it open, click the option) |
| `{ type: 'custom', run(ctx) }` | | your own code |

`value` may be a `{{var}}` string, `{ term: "tours.x.demo_title" }` (that term's current wording), or `(ctx) => value`. Any action can set
`onNext: true | false` to choose whether the demo waits for Next. `demo: {
action }` gives a demo its own action (hands-on keeps the plain `action`, so
a menu link can open as a demo step opens yet still be clicked by Next
hands-on), `demo.delay` / `demo.readTime` set its
pace, and `demo.nextLabel` relabels its Next button ("Save it").

Use `onNext: false` for a click that only shows something (a tab, a
section): the demo clicks it as the step opens, so what the card describes
is on screen while it is read, and the step still waits for Next or its
countdown. Leave a click that changes something (Save, Create) on Next.

An item in a menu (the avatar's `UserMenu`, or any `Dropdown`) takes two
steps: one lights the menu's trigger and opens it (`{ tour: 'user-menu' }`
with a demo `{ type: click, onNext: false }`), the next lights the item
(`{ tour: 'user-menu-item', id: 'admin' }`) and Next clicks it. A press on
the tour card does not count as a click outside, so the menu stays open
between the two.

The demo types through React's native value setter plus an input event, so the
component's own state updates exactly as if a person had typed. Into a rich
editor (CodeMirror, anything contenteditable) it types through the browser's
editing command, one character at a time, so the editor keeps its own
document.

Hands-on, every step has **Next**:
- A field step (type, select, toggle) puts the cursor in its field, and
  finishes only on Next. Typing, picking or leaving the field never moves the
  tour on, so a person who isn't done isn't rushed, and a value that is
  already right (a default priority) is simply kept.
- The tour does nothing with Enter. It behaves as it always does in the app;
  people aren't trained into a habit the app doesn't have.
- A click step finishes when the person clicks the button, or presses Next,
  which clicks it for them. Doing both at once moves on one step, not two.
- A step with its own `doneWhen` that waits on the app (a save request, a
  row appearing) and isn't a click step holds Next, saying "Do this in the app
  to continue", and moves on by itself once that happens.

### doneWhen (when the step is finished)

Each action has a default (type, select and toggle: Next; click: clicked;
none: Next). Override with:

- `'next'`
- `{ event: 'click' | 'input' | 'change' | 'submit', target? }`
- `{ value: 'filled' | 'exact' | /regex/ | fn, target?, commit: 'blur' | 'immediate' }`
- `{ checked: true }`
- `{ route: '/goals' | /regex/ | fn }`
- `{ appears: locator }` / `{ disappears: locator }`, e.g. the new row, or the modal closed
- `{ request: { method: 'POST', path: '/api/goals' }, status? }`: a request finished, 2xx by default
- `(state) => boolean`
- `{ all: [...] }`, `{ any: [...] }`; an array means all

There are **no timers**. The runner re-checks on every DOM change, route change,
event and request.

### Other step options

- **`route`:** a string or `(ctx) => string`. `routeMatch` sets what counts as
  already there: an exact path, `'/app/*'` (that page or anything under it),
  a RegExp or a function.
- **`placement`:** `auto`, `top`, `bottom`, `left`, `right` or `center`.
- **`block: false`:** don't dim or lock the rest of the page.
- **`demo.allowInput`:** let the person use the spotlit control during a demo.
- **`demo.advanceAfter`:** this step's demo countdown in seconds (`0` waits
  for Next); see `demoAdvance`.
- **`demo.dim`:** how long this step dims the page in a demo; see `demoDim`.
- **`skipIf`:** skip the step when it doesn't apply: `(ctx) => bool`, or a
  condition as data, as in doneWhen (`{ route: '/app/issues' }`).
- **`optional: true`:** skip it when its element never shows.
- **`waitTimeout`:** how long to look for the element. When it runs out, the
  card says it can't find the step and offers Try again, Skip or Pause.
- **`recheck(ctx)`:** for a step that changes something saved (a setting),
  returns whether that change still holds; may be async (ask the app's API).
  See Continuing, below.
- **`allowBack: false`.**
- **`onEnter(ctx)`, `onExit(ctx)`;** on the tour itself, `onStart` and `onComplete`.

## Continuing a tour

Pause, End, a reload or a link away all keep the tour's place. Continue picks
up from it with the screen as it was:

- **Fields come back.** What the person had entered in each field step is
  kept, and refilled on Continue: text, a picked option, a ticked box, a rich
  editor. It is kept **in this browser only** (never in user settings), since
  it is whatever was typed into a form; continuing on another device reopens
  the form empty. It is dropped when the run finishes or restarts.
- **The screen is rebuilt.** When the step left was inside something that is
  gone (a closed modal), the step's `resumeFrom` names the step that opens it.
  Continue replays from there, fast and with the card hidden: clicks are
  pressed and fields refilled, up to the step the person left. A step the
  replay can't find shows as missing, as any step would.
- **Saved changes are rechecked, never re-applied.** A setting an earlier step
  changed may have been put back while the tour was away, on purpose. A step
  with `recheck` is asked on Continue; if its change no longer holds, the tour
  lands on that step, says it has changed since, and the person does it again
  (or stops). Its old value is not refilled.

Only the tour's own fields are kept. A field no step covers comes back
empty. A custom control that isn't a native input,
select, checkbox or contenteditable may not refill; the tour then stays on
that step for the person to fill in.

**A tour that changes an existing setting** leaves it changed until the
person decides: the end review offers to put it back (README, "Keep or undo what a tour
made"). A setting kept
somewhere other than a database record (a file, another service) isn't
seen; end such a tour with a step that puts it back.


## Keeping tours in step with the app

A tour names routes, wording and elements, so a change to the app can break
it. Three things catch that:

1. **`Handrails::TourCatalog.check(Handrails::TourCatalog.load_source, routes:)`**
   in an rspec for a tour file, and **`checkTours(tours, { terms, routes })`** for tours in
   code. Both use the same rules. They list
   every term key with no wording, every route no `<Route>` matches, and
   missing, repeated or dangling step ids (`resumeFrom`). Pass the app's
   locale keys and its `App.jsx` paths. A bare `*` fallback is ignored, since
   it would match everything.
2. **Run each tour in a real browser** before shipping a change to the screens
   it covers, in both modes. That's the only check that sees whether each
   step's element is on screen. The card carries `data-tour-phase`
   (`ready`, `performing`, `waiting`, `missing`) for a script to wait on:
   a demo's Next is disabled while it types, and a disabled button swallows
   a click. A headless-browser script that plays every tour, run in CI,
   catches a screen change before people do.
3. **At run time**, a step that can't find its element shows "Can't find this
   step" and calls the host's `reportError` with a `TourStepMissing` error, plus
   `{ tourKey, stepId, mode, path }`. Wired to the app's error reporter, a
   drifted tour arrives as an error.

## Text

Step titles and bodies are term keys (anything with a dot and no spaces), or
`(ctx) => string`, translated by the host's `useTerm`. The package's own wording
(Next, Back, the menus) is under `handrails.*`, with English defaults; give
those keys to your i18n to translate or reword them.
