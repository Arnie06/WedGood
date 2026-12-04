# Information architecture and UX flows

## Route map

Paths below are proposed Next.js App Router routes; `w` is an opaque workspace ID. Public URLs are not permission credentials.

| Route | Page and primary action |
|---|---|
| `/`, `/features`, `/pricing` | Editorial public landing, explore product, start planning; no invented testimonials |
| `/sign-in`, `/sign-up`, `/invite/[token]` | Authenticate or redeem collaborator invitation |
| `/onboarding` | Create/resume wedding and select preferences |
| `/app` | Select accessible workspace or create one |
| `/app/[w]` | Home: next step, metrics, needs attention, events, quick add. Home's menu also lists Needs attention and Shared with you |
| `/app/[w]/vendors` | Vendors overview: wedding targets, shared planning preferences and scoring weights (`?weights=1` opens them), estimated airport travel time, and the venue, vendor, quote and mood board tools |
| `/app/[w]/settings/event` | Wedding details, grouped as The couple (partner names, wedding name), When and where (date, location, time zone) and Targets (guest count, budget, currency) |
| `/app/[w]/prospect`, `/prepare` | Redirect to Vendors (`/prepare?weights=1` keeps the weights parameter) |
| `/app/[w]/plan/overview` | Plan overview: event links, checklist progress, calendar download and planning tools |
| `/app/[w]/guests/overview` | Guests overview: guest list, invitations and RSVPs, enabled guest emails, website, seating and meals |
| `/app/[w]/money` | Money overview: projected total, recorded payments, outstanding balances and scheduled payments |
| `/app/[w]/share` | Share overview: recipient-specific packages and coordinator handoffs |
| `/app/[w]/promote`, `/package`, `/pay`, `/more` | Redirect to Guests overview, Share, Money and Home |
| `/app/[w]/discover`, `/discover/venues`, `/discover/vendors` | Search and filter saved candidates. Browse venue photos and categories in list or grid view, or view vendor photos alongside their list entries. |
| `/app/[w]/discover/[id]`, `/discover/[id]/quotes/[quoteId]` | Record summary, website, private photo, pricing, notes, planning actions, quotes and files |
| `/app/[w]/discover/compare`, `/discover/compare/[id]` | Shortlists, criteria and selected options; decide |
| `/app/[w]/vendors`, `/vendors/[id]` | Pipeline and detail, proposals, commitments, contacts |
| `/app/[w]/plan`, `/plan/events` | Checklist and event setup |
| `/app/[w]/plan/events/[eventId]/guests` | View this event’s roster, add people from the master list and remove them from the event |
| `/app/[w]/budget`, `/budget/payments` | Budget categories, forecast, due payments; add expense/payment |
| `/app/[w]/guests`, `/guests/[id]` | Guests and households; import/add/invite |
| `/app/[w]/guests/invitations` | Event-specific invites, response and delivery status |
| `/app/[w]/seating`, `/app/[w]/plan/events/[eventId]/seating` | The Seating index lists started charts and their status. Each chart opens under its own event, where tables, guests, meals, snapshots and print are available. |
| `/app/[w]/plan/meals`, `/app/[w]/plan/events/[eventId]/meals` | The Meals index (Guests) shows a card for each event with meal choices: totals, who still needs to choose, links to the event's meal plan and event page. Meal choices are set up on the event's meal plan; every invitation to that event asks about them. Invitations & RSVPs links there rather than holding its own copy. |
| `/app/[w]/design` | Browse mood boards with cover photos and custom categories. New board opens a tray. |
| `/app/[w]/website` | Editor, preview and publish |
| `/app/[w]/day-of/[eventId]` | Timeline, tasks, contacts, package |
| `/app/[w]/packages` | Preset/custom sections, preview, create snapshot |
| `/app/[w]/settings`, `/settings/event`, `/settings/display`, `/settings/members` | Wedding details, display, people and access, and a link to all workspaces |
| `/w/[slug]` | Published guest website; only public allowlisted fields |
| `/rsvp/[token]` | Scoped, accountless event invitation flow |
| `/shared/[token]` | Restricted package redemption (only when configured) |

All submenu paths in the shorthand table live under `/app/[w]`. Public preview uses the authenticated editor or a restricted token. The workspace menu is Home, Vendors, Plan, Guests, Money, Share and Settings (ADR-042); the five middle sections can be opened in any order. Vendors holds venues, the vendor list, quote comparison, mood boards and all saved options. Plan holds the checklist, events, the wedding day (timeline, check-in and handoff) and lodging. Guests holds the guest list, invitations and RSVPs, guest emails, the guest website, and the all-events Seating and Meals indexes (each event's own seating and meals stay as event tabs under Plan). Money holds the budget and bookings and payments. Share holds packages and links to coordinator handoffs. Settings holds wedding details, display and people and access. Desktop shows Home above the sections and expands each section in place. Mobile shows the five sections below the page and Home and Settings in the masthead. Each section has a subpage disclosure on mobile. Breadcrumbs link to parent records and the section where the tool lives. There is no global event switcher: events are chosen on the Events index, the event page switcher, and event-scoped pages. Menus use the member’s permissions and the workspace’s enabled features. Existing tool URLs, including `/discover` and `/plan`, continue to work; only section landing pages moved. The Events index (Plan) shows a card per event, like the Seating and Meals indexes: reply status badge, date, venue, attending/waiting/planning number and "Open the event page". The event page (`/plan/events/[eventId]`) is a header card of key facts (date, time frame read from the agenda, venue, planned attendance, RSVPs with reply-by date, planning number against capacity, Edit event, a collapsed "needs attention" disclosure and the event switcher) above tabs: Venue, Vendors, Guests, Meals, Seating, Agenda, Budget (and Shuttles when enabled). Each tab is a child route (`/vendors`, `/guests`, `/meals`, `/seating`, `/agenda`, `/budget`; Venue is the event route itself) rendered below the header by a shared layout, so switching tabs swaps only the panel, keeps a shareable URL and works with Back. The event switcher keeps the current tab. Venue offers choose, change and remove (remove previews what changes, like a change). Meals holds the meal plan and the caterer count; Agenda is the same agenda editor as the wedding-day timeline. Totals-only members see counts in the header and tabs under the guest-totals sharing rule, never names. The labelled sample workspace at `/preview` retains its demo navigation.

## Screen contracts

Every authenticated screen identifies current wedding, page title, one primary action, meaningful empty/loading/error/permission-denied states, and contextual breadcrumbs. Detail pages link to related records rather than duplicated copies. Mutations show pending, success or recoverable failure. Draft input is preserved on server validation errors. Do not use disabled nav for nonexistent features; omit or clearly label preview.

| Screen | Information hierarchy | Critical interaction |
|---|---|---|
| Home | Countdown if known, progress, committed/paid/forecast, RSVP, next three actions | Quick add, deep link to related filtered page |
| Vendors | Planning targets and preferences, saved candidate lists, fit checks and mood boards | Set preferences, save an option, or compare quotes |
| Compare | Criteria, all-in known totals, unknown rows, capacity fit, evidence | Adjust weights, read inclusions, record decision |
| Vendor detail | Stage, proposal options, contact, notes, contract, costs/tasks | Book manually with confirmation and commitment creation |
| Budget | Target, paid, outstanding obligations, forecast, reserve, category table | Create line, add payment/refund, edit target, audit math |
| Guest list | Attendance counts by event, households, filters | Import preview/commit, add guests, invite, RSVP update |
| Seating | Chart index, assigned and unassigned guests, capacity, tables and meals | Start a chart on its event, then use the floor plan or accessible list |
| Plan | Event links, checklist progress and event-specific planning tools | Open or create an event, complete or assign a task, or reschedule flexible work |
| Website | Template, editable blocks, preview, publication status | Explicit publish/unpublish, guest-specific visibility |
| Share (packages) | Recipient/purpose, selected sections, permission and redaction | Preview exactly, generate fixed snapshot, download |
| Wedding day | Chronological agenda, owners, contacts, print/offline links | Add/edit timeline, handoff to coordinator |

## Journeys with acceptance conditions

### A. First 5 minutes
1. Register/sign in. Create workspace name; choose date/location or skip; optional target and guest count; choose style/priorities; invite partner or skip.
2. Show useful task template and dashboard with missing-data prompts. Do not invent wedding date, venue or budget. Save progress across reload. Avoid default email invitation until explicit consent.
3. Quick-add first venue or guest. Return to intended page after sign-in.

### B. Discovery to commitment
1. Save a venue or vendor and add its website and research details. Saving a new website link can add its preview photo when the record has no photo. Use the photo tray to upload, replace, remove, or retry import from the saved site. Record a quote from the candidate page with an optional web link, private files, or both. Add cost lines after saving.
2. Compare two or more options using same guest count, currency and fee basis. Flag unknowns, mandatory fees and capacity. User changes preferences, reads details, selects option.
3. Review selection. Explicitly record booking and confirmed costs/dates, never send or sign on user's behalf. Transaction links vendor, proposal, commitment and ledger. Dashboard and tasks update.

### C. Import to RSVP
1. Upload CSV with mapping and preview. Show invalid rows, possible duplicates and consent warning; commit validated rows idempotently.
2. Open the event guest list and choose eligible individuals or households from the master list. Set plus-one rules and an optional reply deadline. Adding guests makes copyable event invitation links. Sending is a separate action.
3. Guest opens mobile link, sees eligible events and household members, responds per person, enters meals/approved plus-one, gets confirmation. No other households visible. Updates are idempotent and concurrent edits detected.
4. Owner sees that event’s roster, counts and replies. Removing a guest ends their eligibility for that event, releases their seat and keeps their master record. Revoke a live multi-event link before changing its roster. Response changes update seating and estimated catering. Contracted guest minimum remains unchanged.

### D. Seating to caterer package
1. Open the reception event and start its chart in the Seating section. Add tables and capacities. Accepted guests appear in the unassigned queue, with tentative guests clearly marked. The chart appears on the Seating index.
2. Assign by table selector or drag where supported, prevent duplicate/overcapacity. Change RSVP to declined: unassign on default policy and retain history, alert if layout previously finalized.
3. Review final counts, meals, missing selections, access needs and stale version. Generate caterer snapshot excluding unrelated contacts/budget/private notes. Download from mobile; old snapshot marked stale when plan changes.

### E. Planning changes and package
1. User changes target guest count or wedding date. Display impacted estimates and warnings; explicit confirmation for flexible task reschedule. Do not change signed payments or invitations silently.
2. User creates planner package, chooses sections, examines redacted preview and generates fixed snapshot. Access expires/revokes if using token; previously downloaded file cannot be recalled. Document version and source revision visible.

### F. Error/recovery
Network loss: preserve draft, show retry; no fake save. Expired invite: friendly message with contact host, no sensitive details. Conflict: compare last saved version, retry/reload or manual merge. Missing provider: display configuration status and permitted manual fallback. Permission denial: avoid leaking existence of other workspace data.

The add-guest and edit-guest trays offer an inline household editor below the optional household selector. Existing households expose Edit household; a new name exposes Add household information. Household name, mailing address and notes save separately from the guest, with server authorization and version checks for existing households. Cancel preserves guest fields. An open household editor must be saved or canceled before guest submission; successful household saves collapse the editor and update the selection. The editor explains that changes affect everyone in the household.
