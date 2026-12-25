# house-calendar

`house-calendar` turns private house calendars into redacted, shareable availability.

It is built for the case where you want trusted people to know whether a room or house is free without exposing raw event titles, guest names, or your full personal calendar. The product is meant to stay lightweight: it helps people coordinate stays, but it is not a booking marketplace and not a public calendar mirror.

![House calendar viewer screenshot](./public/readme/viewer.png)

## What It Does

- Imports private calendar data and interprets it into typed internal facts
- Derives room and whole-house availability instead of rendering raw calendar events
- Surfaces short same-day timed notes alongside availability when the owner adds them to the source calendar
- Redacts guest details and only shows housemate presence when configured explicitly
- Supports one deployment with multiple houses, each with its own branding and parsing rules
- Keeps the viewer experience read-only until stay requests have real notification or requester-auth support
- Gives the owner password-based admin access with manual sync and invitations for selected houses or all houses
- Can optionally create events in an owner’s Google Calendar from admin or the API
- Protects admin login with configurable app-level throttling and optional Cloudflare Turnstile
- Supports optional error reporting with a separate [browser diagnostics opt-in](./DEPLOYMENT.md#sentry)

## Docs

- [DEVELOPMENT.md](./DEVELOPMENT.md) for setup, local workflow, commands, and admin bootstrap
- [DEPLOYMENT.md](./DEPLOYMENT.md) for provider-agnostic deployment requirements and config/env setup
- [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution expectations and review guardrails
- [ARCHITECTURE.md](./ARCHITECTURE.md) for system boundaries, data flow, privacy model, and technical direction
- [ROADMAP.md](./ROADMAP.md) for deferred product work and request workflow prerequisites
- [AGENTS.md](./AGENTS.md) for project-specific agent instructions
- [config/config.example.json](./config/config.example.json) for the checked-in config shape

## Quickstart

1. Install dependencies with `bun install`
2. Start Postgres with `bun run db:start`
3. Optionally copy `config/config.example.json` to `config/config.json` for private local overrides
4. Start the app with `bun dev`
5. Run `bun run ports` to see the worktree-specific local URL

Full setup, config, and day-to-day development commands live in [DEVELOPMENT.md](./DEVELOPMENT.md).

## Calendar Setup

- **ICS for availability.** Give each house a private iCal feed URL. Manage
  events in your calendar app, and house-calendar imports them for viewers.
  [Configure ICS feeds](./DEPLOYMENT.md#ics-feeds-for-availability)
- **Google OAuth for event creation.** Connect an owned Google Calendar to
  create events from house admin or the API. Availability still comes from the
  same calendar’s ICS feed. Google Personal mode is recommended for a sole
  owner because it avoids the seven-day OAuth testing limit.
  [Configure Google OAuth](./DEPLOYMENT.md#google-calendar-event-creation)

## Creating Calendar Events

Create events in your source calendar or enable the optional Google Calendar
pilot to create them from admin or the API. Edit and delete events in the source
calendar. The app interprets imported events into redacted availability.
See [Google Calendar setup](./DEPLOYMENT.md#google-calendar-event-creation).

Use the month picker at the top of a house page to jump through the calendar.
**Today** brings the current date into view. Browsing keeps the selected date
and its share link intact. Drag across dates to see the availability of each
day, or choose **Select dates** and pick both ends of the range. An eligible
admin can start an event from the range. For stays, each selected date is a
night and checkout is the next day.

On an unlocked house page, signed-in admins with access to that house can
choose **New event** when Google Calendar is connected. In the event editor,
select **Stay**, pick arrival and checkout on the calendar, then
choose a room, **Whole house**, or **Unassigned**. Choose **Tentative** to
show the stay as tentative on the calendar. The room options show availability
for the selected nights. Use **Timed event** for logistics. The
Owner can use **Other all-day** to write a custom title.

- Use all-day events for stays and occupancy, such as `Someone stays (guest room)` or `Someone stays (whole house)`.
- For a whole-house stay, you can also write `Guest family - whole house`, `Guest family: whole house`, or `Guest family (whole house)`. Dashes, slashes, pipes, commas, and bullets work as separators. Append `(tentative)` for an unconfirmed stay.
- Use `crashes` as a stay keyword when that better matches the source calendar language, such as `Someone crashes (guest room)`.
- Use couch, sofa, or floor language for shared-space crashes, such as `Someone crashes on the couch` or `Someone crashes (floor)`. These block whole-house availability, keep every configured room free, and show a generic shared-space note.
- Use `maybe stay` or `(tentative)` in the title when the stay is not confirmed yet.
- Use `(unassigned)`, `(unknown room)`, or `(room TBD)` when someone will stay but their room has not been chosen. The day and affected room availability show as needing interpretation until you assign a room.
- Use the configured housemate shorthand for presence and travel, such as `Michael (TPE)` or `Michael in Tokyo (not staying)`.
- Use short timed events for same-day logistics you want viewers to see, such as `Cleaner 1pm-3:30pm JST`.

Timed event titles are shown to viewers as written. Keep them short and
intentionally shareable.

If you want more control, each site can configure timed notes under
`calendarDisplay.timedNotes` in config:

- `enabled` turns viewer-facing timed notes on or off. It defaults to `true`.
- `showTime` controls whether the calendar UI shows the event time range.
- `textSource` chooses whether the note uses the event `title`, the event description, or `title_then_description`.

## Privacy Rules For Events

- Overnight stays and presence updates shape the calendar status, but viewers do not see those source events listed back as raw calendar entries.
- Short timed events can appear in the calendar UI as simple day notes on the matching date.
- If you mark a timed event as private or confidential in your calendar app, it will be hidden from viewers.
- Hidden timed events also do not change the room or whole-house availability shown in the UI.
- If a timed note will be visible to viewers, write it the way you want it to appear in the calendar UI.
