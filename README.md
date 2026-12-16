# Synq — daily tracker

Attendance (one-tap punch in/out), daily tasks and star ratings for Synq.
Next.js 16 (App Router) + Supabase (Postgres + Auth). Black & white liquid-glass theme with White Matrix blue accents and dark mode. Powered by White Matrix Software Solutions.

## Who sees what

| Role | Signs in at | Can |
|---|---|---|
| Super admin | `/admin` | Everything: create people and teams, pick leads, assign members, reset passwords and pictures, rate / react to / message anyone, review incentive claims and tidy the project list, activity log |
| Admin (CEO) | `/login` | See everyone: live attendance, tasks, star ratings, history, CSV export. Like / dislike any task, and send any person a to-do or note that pops up on their dashboard. **Incentive sprints**: every lead's targets and KPIs, approve claims (up to ₹5,000) or return them with a note |
| Team lead | `/login` | Punch in/out; log and rate each member's tasks 1–5 stars (with notes); a **To rate** queue of every unrated task from the last 14 days; a **This week** summary per member; send to-dos and notes to one member or the whole team; download the team CSV; log own work; **incentive sprint**: pick projects, set and tick off targets, submit the claim |
| Employee | `/login` | Punch in/out; add today's tasks; see their ratings, CEO reactions and to-dos, and history |
| Intern | `/intern` | The same portal as employees, with an Intern badge. Rated by their team lead |
| Client | `/login` → **Client** | Only the projects given to them: each project's stage (Takeover if it applies → MVP → UAT → UAT fixes → Live) with the day each was reached, percent complete, the team lead(s), what was delivered and what is planned this sprint and next. Ask for a new project and see the answer. Never sees evidence, claims, money, people or attendance |

### Divisions: Tech and Business Development (BD)

Every team lead, employee and team belongs to one division. When the super admin adds a lead or employee they must pick **Tech** or **Business Development**; teams are created inside a division and only accept a lead and members from it (the database enforces this too). The CEO and super admin see both. Dashboards, the people list, the daily report and the CSV can all be filtered to All / Tech / BD.

### Daily report

`/report` (CEO and super admin): for any day, every person grouped by division → team, with exact punch-in and punch-out times (to the second), hours worked, absentees, each task with its stars and the lead's comment, and the day's average. Printable, with a one-day CSV.

### Incentive sprints (team leads)

The company's incentive claim form, built in. Every month has three sprints: **Sprint 1** is the 1st–10th, **Sprint 2** the 11th–20th, **Sprint 3** the 21st to the month end. A claim is due the day after its sprint ends (the 11th, the 21st and the 1st).

- **Team leads** (`/sprint`) pick the projects they work on (client project, internal project or internal tool; anyone can add a missing one), set targets for the sprint against the form's milestones (project takeover, MVP, UAT deployment, UAT fixes, production deployment, other approved milestone), tick each one off with the date and evidence (a link or a note), answer the trainee-onboarding question, list extra achievements and blockers, and submit the claim from the sprint's last day. Planning reaches one sprint ahead. A submitted claim is locked until they withdraw it or it is returned.
- **KPIs** are worked out from the ticked-off targets: a client milestone this sprint, internal project progress this sprint, internal progress within the last five sprints, plus the lead's trainee answer.
- **The CEO and the super admin** (`/sprints`) see every lead's targets, KPIs and claim for any sprint, review the queue of submitted claims oldest first, approve an amount (at most ₹5,000 a sprint, so at most ₹15,000 a month) or return the claim with a note, and keep the shared project list tidy (rename, archive). Submits, withdrawals, reviews and project changes are in the activity log.

### Client portal

Client project cards show numbered work steps, the assigned team leads, completed-step counts and work progress. Modules form the detailed work plan: overall progress is their average percentage. Before modules exist, the portal uses the project's sprint targets as steps and counts completed targets, counting carried targets once. Delivery stages remain a separate timeline. Open a project to see every step; cards preview the first five. No work is invented for projects without a plan.

For phase-based plans, name phase modules `Phase 0 - Discovery`, `Phase 1 - Prototype`, and so on. Begin a task's details with `Phase 1:` to associate it with that phase. The portal initially shows only phases; click a phase to expand its tasks and their progress. Phase progress averages its child tasks, and overall progress averages phases without counting tasks twice. A phase without tasks retains its own manually updated progress. Tasks without a matching phase remain visible. The staff project page continues to let leads edit each phase and task.

The client portal shows project tasks assigned to active employees/interns in the project lead's team. Lead personal assignments, unassigned tasks and work owned by other teams stay on the staff page. Each expanded phase has one collective team task list and combined progress, without individual assignment cards or owner labels. Unassigned phase containers remain visible but do not contribute saved progress from unrelated work. Assign a team member using the staff module editor to publish a task to the client view. The project page refreshes every 30 seconds while visible and online, pausing while the user edits a field. Sprint plans and deliveries are limited to the currently assigned project leads.

### Team assignments and work reporting

Staff sign in with their existing Team account. Leads open **My team → Team projects → project** to create tasks, select a phase, choose an assignee from their active team and set a due date. The assignee dropdown on an existing task changes who is responsible. The CEO and super admin retain management access.

Employees and interns open **Today → Team projects → project**. They see their own assigned tasks, including completed work, and can update status/progress or use **Record work** to add a dated work update. They may also record other work they did: choose its phase, enter the task name and result, and set status/progress. Such tasks are always assigned to the reporting member; they cannot assign or update someone else's work. The lead sees these reports in the project's team updates and client messages, and the client sees collective team tasks and progress. Removed/inactive team members and unrelated teams cannot use this workspace. Archived projects cannot be changed. No database migration is required for this workflow.

Leads receive persisted in-app notifications when members record work, change task status/progress, or punch in/out. Assignment/reassignment also notifies the new assignee. Unchanged task saves do not send another progress notification. A daily progress digest highlights not-started, testing, on-hold and overdue tasks while the lead is using the app. These notifications use the existing inbox and can be dismissed normally; this is not an email or background push service.

**My team → Team project progress** and the lead's project page show task totals, status counts, deadlines, last task updates and each member's progress. Progress is based on reported task updates; attendance is shown separately. Staff and client workspaces read the same saved project modules and refresh every 30 seconds while visible. The client percentage follows its phase roll-up, while the lead's task summary averages assigned tasks.

Backend verification commands:

```bash
node --env-file=.env.local scripts/check-backend.mjs
node scripts/check-team-progress.mts
node scripts/check-project-permissions.mts
node scripts/check-project-assignment.mts
node scripts/check-project-work.mts
```

With the local app running, `node --env-file=.env.local scripts/check-project-flow.mjs` verifies the live role-specific workspaces, assignments, notifications, daily digest, member work updates, attendance events and client progress. It creates isolated temporary accounts/project and removes them in its cleanup step; it does not change existing account credentials.

The CEO and super admin can assign team leads from the staff project page (`/projects/[id]`). Assigned leads add modules with an owner and due date, update status and progress, and set sprint targets. These updates appear in the client portal when it refreshes. Clients can sign off modules in Testing.

The CEO and the super admin add client accounts on **Clients** (`/clients`): contact person, company, username and password, and the projects the client follows. Clients sign in from the sign-in page with the **Team · Intern · Client** switch at the top (`/login/client`), and each door admits only its own people. What a client sees comes from the leads' sprint targets: a stage is reached on the day its first target was ticked off, and the delivery-stage percentage counts the stages reached. Requests a client sends wait on the Clients tab (the tab shows how many) until someone accepts one, as a new project or an existing one, or declines it with a note; the client sees the answer and can withdraw a request while it waits. Every change is in the activity log.

Punch times are stamped by the database (`now()`) inside the `punch()` function. Nobody can type or edit a time.
"Today" is the company day in **Asia/Kolkata** — change `company_tz()` in the migration if you need another zone.

## Set up Supabase (one time)

1. Create a Supabase project.
2. **Run the schema**: open SQL Editor, paste `supabase/setup-all.sql` and run it once. It is every file in `supabase/migrations/` in order:
   `20261205000000_init.sql`, `20261206000000_ceo_feedback.sql`, `20261207000000_interns_avatars.sql` (creates the public `avatars` storage bucket), `20261208000000_sprints.sql` (incentive sprints),
   `20261209000000_detailed_tasks.sql`, `20261210000000_lead_second_shift.sql`, `20261211000000_leave_corrections.sql` (leave, holidays, punch fixes), `20261212000000_company_wfh_days.sql` (company work-from-home days) and `20261213000000_client_portal.sql` (client accounts and their project requests).
   **Already set up?** Run only the migrations you haven't run yet, e.g. just `20261213000000_client_portal.sql`. Never run `setup-all.sql` on a project that has data.
   (Or with the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.)
3. **Auth settings** (Authentication → Sign In / Providers → Email): keep Email enabled. Turn **off** "Allow new users to sign up" — accounts are only created by the super admin. Email confirmation doesn't matter (accounts are created pre-confirmed).
4. **Keys**: `.env.local` already has this project's URL and publishable key. Add the **secret key** (Project Settings → API Keys → Secret keys, `sb_secret_…`) to `SUPABASE_SECRET_KEY=`.
5. **Create the super admin**:
   ```bash
   node --env-file=.env.local scripts/create-superadmin.mjs
   ```
   Running it again with the same username resets that password.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:3000/admin, sign in as the super admin, then:
1. **People → Add person**: add the CEO (role Admin (CEO)), then Tech and BD leads and employees — each asks which division. Share each username + password privately.
2. **Teams**: under Tech and under Business Development, create teams, pick each lead, add employees.

Everyone else signs in at http://localhost:3000/login — the **Team · Intern · Client** switch at the top changes doors (http://localhost:3000/intern, http://localhost:3000/login/client).

## Running on the free Supabase plan

Synq is built to run comfortably on Supabase **Free**:

| Free limit | How Synq stays inside it |
|---|---|
| 500 MB database | A year of daily use for ~100 people is a few MB (attendance, tasks and messages are small rows). |
| 1 GB file storage, 5 GB transfer / month | Profile pictures are ~15 KB WebP, cached by browsers for a year. Nothing else is stored. |
| Built-in email: only a few per hour | Synq sends no emails — accounts are created already confirmed, sign-in is username + password. |
| Realtime / Edge Functions quotas | Not used. CEO pop-ups are a light check every 30 s, only while the tab is visible. |
| **Project pauses after 7 days with no activity** | Daily use keeps it awake. For long holidays, point a free uptime monitor (e.g. UptimeRobot or cron-job.org) at `https://YOUR-DOMAIN/api/health` once a day. It returns `{"ok":true}` and reveals no data. |
| **No downloadable backups** | Super admin → Activity → **Download backup** saves every table as JSON. Do it weekly and keep the files somewhere safe. |

If a paused project is opened, restore it from the Supabase dashboard (Project → Restore); no data is lost.

Hosting is free too: any free Node host works. Note Vercel's free **Hobby** plan is for personal, non-commercial use — for company use, check the host's terms or use a plan that allows it.

## Security model

- Row Level Security is **on** for every table with **no policies**, so the browser key can read or write nothing directly.
- All reads/writes run on the Next.js server with the secret key, after a role check in `src/app/actions.ts` / each page.
- The only thing a signed-in user's own token can do is call `punch('in'|'out')`.
- A client is a sign-in with a `clients` row and no `profiles` row, so every staff page and action already turns them away. Client pages read only the projects in their own `client_projects` rows, and never evidence, claims or amounts.

## Deploy to production

1. Push the project to a private GitHub repository (`.env.local` is git-ignored — never commit it).
2. On **Vercel**: New Project → import the repo. Framework is detected as Next.js.
3. Add the three environment variables (Production and Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`.
4. Deploy. Then in Supabase → Authentication → URL Configuration, set **Site URL** to your production domain.
5. Functions run in Tokyo (`hnd1`, set in `vercel.json`), next to the Supabase database (AWS ap-northeast-1): every page makes several database calls, so the server must sit beside the database, not beside the user. If you move the database to another region, change `regions` in `vercel.json` to match.
6. Before rollout: make sure sign-ups are **off** in Supabase Auth, create the super admin, and test one account per role (super admin, CEO, lead, employee, intern).

Any other Node host works too: set the same env vars, `npm run build`, `npm start`.

### Cloudflare (Workers, via the OpenNext adapter)

Cloudflare runs Next.js apps on **Workers** (its Next.js-on-Pages adapter is deprecated); it lives in the same "Workers & Pages" dashboard. The free plan allows commercial use. Config is already in the repo: `wrangler.jsonc`, `open-next.config.ts`, and the `preview` / `deploy` scripts.

**From GitHub (deploys on every push):**
1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → pick the repo.
2. Build command: `npx opennextjs-cloudflare build` · Deploy command: `npx opennextjs-cloudflare deploy`.
3. **Build variables** (needed at build time, they are baked into the browser code): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. **Variables and Secrets** on the Worker (runtime): add the same two, plus `SUPABASE_SECRET_KEY` as a **Secret**.
5. Deploy, then set Supabase → Authentication → URL Configuration → **Site URL** to the `*.workers.dev` address (or your custom domain).

**From this computer instead:** `npx wrangler login`, `npx wrangler secret put SUPABASE_SECRET_KEY`, then `npm run deploy` (the `NEXT_PUBLIC_*` values come from `.env.local` at build time).

Notes: `npm run preview` runs the Cloudflare build locally. The worker is ~1.5 MiB gzipped (free limit 3 MiB). The free plan caps CPU time per request at 10 ms; database waits don't count, but if busy pages ever return error 1102, the $5/month Workers Paid plan lifts the cap. `src/proxy.ts` runs as Node middleware, which OpenNext marks experimental on Cloudflare: it built and ran fine in testing, but if sign-ins ever stop sticking after deploy, that is the first place to look.

Speed notes: pages load their data in parallel, the clock is one database call, avatars are resized to 256 px WebP (~15 KB) in the browser before upload, and the browser never talks to the database directly.
