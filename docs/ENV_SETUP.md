# Environment setup

This app runs against **two fully separate AWS environments** — dev and
prod — each with its own Cognito User Pool, DynamoDB tables, and S3 bucket.
Nothing in the app code knows about "dev" or "prod"; it only ever reads
table/bucket/pool names from environment variables, so which environment
you're pointed at is purely a matter of which env file (locally) or which
Amplify branch config (deployed) is active.

## Local: two env files, not one

Next.js natively loads `.env.development.local` when running `npm run dev`,
and `.env.production.local` when running `npm run build && npm start` —
both are gitignored, same as `.env.local` was before. Put the **full** set
of variables in each (don't split values between this and a shared
`.env.local` — that gets confusing about which environment you're actually
pointed at):

```
# Client-side (exposed to the browser, used by Amplify Auth)
NEXT_PUBLIC_AWS_REGION=eu-west-2
NEXT_PUBLIC_COGNITO_USER_POOL_ID=
NEXT_PUBLIC_COGNITO_CLIENT_ID=

# Server-side only (used by API routes and scripts/*.js)
AWS_REGION=eu-west-2
DYNAMODB_TABLE_PROGRAMS=grex-fitness-tracker-dev-programs
DYNAMODB_TABLE_RUNS=grex-fitness-tracker-dev-program-runs
DYNAMODB_TABLE_SESSIONS=grex-fitness-tracker-dev-workout-sessions
DYNAMODB_TABLE_EXERCISES=grex-fitness-tracker-dev-exercises
DYNAMODB_TABLE_USERS=grex-fitness-tracker-dev-users
DYNAMODB_TABLE_MEASUREMENTS=grex-fitness-tracker-dev-body-measurements
DYNAMODB_TABLE_CHAT=grex-fitness-tracker-dev-chat-messages
S3_EXERCISE_MEDIA_BUCKET=

# Optional — free trial length in days (default 12). NEXT_PUBLIC_ so
# amplify.yml passes it through to the build.
NEXT_PUBLIC_TRIAL_DAYS=12

AWS_PROFILE=sam-personal
```

(`.env.production.local` looks identical, just with the unsuffixed
`grex-fitness-tracker-*` names from the prod stack.)

The server-side AWS SDK calls (API routes, seed scripts) pick up credentials
from the default provider chain — i.e. whatever `aws configure` /
`AWS_PROFILE` already gives you locally. No access keys need to be
hardcoded.

`next dev` loads `.env.development.local` automatically. The seed scripts
are plain Node, so point them at whichever environment you mean to seed:

```
node --env-file=.env.development.local scripts/seed-programs.js you@example.com
node --env-file=.env.development.local scripts/seed-exercises.js

node --env-file=.env.production.local scripts/seed-programs.js you@example.com
node --env-file=.env.production.local scripts/seed-exercises.js
```

## Deploying each environment's AWS stack

`./aws/deploy.sh` takes an environment argument. Both are the *same*
CloudFormation template — the argument just picks which resource names it
deploys under, so the two stacks never collide:

```
./aws/deploy.sh dev     # creates/updates grex-fitness-tracker-dev-*
./aws/deploy.sh prod    # creates/updates grex-fitness-tracker-* (the original, unsuffixed stack)
```

`prod` always resolves to the original unsuffixed names, so it keeps
updating the existing live stack — it will never rename or recreate it.
Running with no argument at all is the same as `prod`.

1. `./aws/deploy.sh dev` — creates the dev Cognito User Pool, the seven dev
   tables, and the dev exercise-media S3 bucket.
2. Copy the printed outputs into `.env.development.local` (`ExerciseMediaBucketName`
   → `S3_EXERCISE_MEDIA_BUCKET`, `ExercisesTableName` → `DYNAMODB_TABLE_EXERCISES`, `UsersTableName` → `DYNAMODB_TABLE_USERS`, `BodyMeasurementsTableName` → `DYNAMODB_TABLE_MEASUREMENTS`, `ChatMessagesTableName` → `DYNAMODB_TABLE_CHAT`, etc.).
3. `npm run dev`, sign up, then `node --env-file=.env.development.local scripts/seed-programs.js you@example.com`
4. `node --env-file=.env.development.local scripts/seed-exercises.js`
5. `npm run dev` — sign up a *dev* user (this pool is separate from prod,
   so prod accounts don't exist here), start a program.

Repeat with `./aws/deploy.sh prod` and `.env.production.local` for the
production stack — or skip it if prod is already deployed and you're only
setting up dev.

## Copying prod programmes and workouts into dev

`scripts/copy-prod-workouts-to-dev.js` copies the `programs`,
`program-runs` and `workout-sessions` tables from prod into their `-dev-`
tables. The same person has a different userId in each user pool, so users
are matched by email between the prod and dev `users` tables and the dev
userId is written instead. Anything whose user isn't in dev isn't copied
(programmes go by owner, templates by who made them); the dry run lists
what's skipped. It only ever *reads* prod: every write is checked to target
a `-dev-` table, or it stops.

```
AWS_PROFILE=sam-personal node scripts/copy-prod-workouts-to-dev.js                    # dry run
AWS_PROFILE=sam-personal node scripts/copy-prod-workouts-to-dev.js --clear --apply    # empty the 3 dev tables, then copy
AWS_PROFILE=sam-personal node scripts/copy-prod-workouts-to-dev.js --apply            # copy over what's there
```

`--clear` empties all three dev tables first — everyone's data, including
dev-only users'. Without it, copied items overwrite any dev item with the
same key and everything else is left alone. Users sign in to dev once
first so their dev `users` row exists to match against.

## Sign-up and password-reset emails (Amazon SES)

Both user pools are on Cognito's **Lite** tier — the app only uses email +
password sign-in, so nothing from Essentials is needed. Sign-up codes and
password-reset codes are emailed by Cognito; by default from its built-in
sender (`no-reply@verificationemail.com`, capped at about 50 emails a day
per pool). To send them through this account's SES instead:

1. **Verify a sender in SES (eu-west-2).** Preferably a domain (SES →
   Identities → Create identity → Domain, then add the DKIM CNAMEs to its
   DNS) so you can send from e.g. `no-reply@yourdomain`. A single verified
   address works too.
2. **Get SES out of the sandbox** (SES → Account dashboard → Request
   production access). Until then SES only delivers to verified addresses,
   so real users would get no sign-up or reset codes — fine for trying it
   on dev with verified test addresses, not for prod.
3. **Deploy with the sender:**
   ```
   SES_FROM_ADDRESS=no-reply@yourdomain SES_IDENTITY=yourdomain ./aws/deploy.sh dev
   SES_FROM_ADDRESS=you@example.com ./aws/deploy.sh dev   # a verified address: no SES_IDENTITY
   ```
   The stack remembers it, so later deploys don't need the variables.
   `SES_FROM_ADDRESS= ./aws/deploy.sh dev` switches back to Cognito's sender.

## Deployed (Amplify Hosting)

Amplify Hosting doesn't read any local `.env*` file — its own env vars
(App settings → Environment variables, and/or per-branch overrides) are
the only thing that reaches the deployed SSR compute (see `amplify.yml`,
which writes them into `.env.production` at build time). The existing
`main` branch's env vars already point at the prod stack from before this
change — nothing there needs to move.

To get a *deployed* dev environment (not just local `npm run dev`), connect
a second branch (e.g. `dev`) to this same Amplify app in the Console, and
set that branch's own environment variables to the dev stack's outputs
from step 2 above. Each Amplify branch gets its own URL, so dev and prod
end up served from entirely separate domains, backed by entirely separate
data.

## User roles

Every user gets a row in the `*-users` table (keyed by their Cognito
`sub`) the first time they sign in, with `role` = `user`. There are three
roles — `user`, `pt` and `admin`. To make someone
a PT or admin, an admin can change it from Admin mode → Users, or you can
edit that row's `role` attribute directly in DynamoDB to `pt` or `admin`.
The very first admin has to be set in DynamoDB, since nobody can reach the
Users page until then (and admins can't change their own role).

Roles decide which modes appear in the header's mode switcher: users
only get User mode (and no switcher), PTs get User + Trainer, admins get
User + Trainer + Admin. The exercise library lives under Admin mode, and
its write API routes are admin-only. Server routes gate on roles with
`requireRole(request, [ROLES.ADMIN])` from `src/lib/users.js`.

What a user can do inside User mode comes from their **plan**, not their
role (`accessFor` in `src/lib/billing.js`): Trial and Basic can build 5
programmes (plus packs), Pro is unlimited and comes with a PT and chat, and
the free `in_person` plan (see below) runs only what their PT builds, with
chat.

Rows written before this had `basic` or `client` roles. Both are read as
`user` (`roleOf` in `src/lib/profile.js`), and this rewrites them:

```
AWS_PROFILE=sam-personal node scripts/migrate-roles.js dev            # dry run
AWS_PROFILE=sam-personal node scripts/migrate-roles.js dev --apply
AWS_PROFILE=sam-personal node scripts/migrate-roles.js prod --apply
```

Profile pictures are uploaded to the exercise-media bucket under
`avatars/<userId>/`.

## In-person clients (PT invites)

A PT invites someone from Trainer mode → "Invite an in-person client" (email,
optional name). The invitee opens the link (`/join?pt=…&code=…`), creates
an account (or signs in) **with that email**, and accepts. They then:

- are a `user` on the free `in_person` plan — their PT's plan covers
  them, so it never renews or expires by date;
- run the programmes their PT builds, but can't build their own;
- can chat with their PT (and only their PT);
- stay with the PT who invited them — no other PT can take them on until
  that PT releases them (which ends their free access);
- fill in their profile details (name, address, height, weight) on the home
  page as usual.

Rules:

- **Expiry and limits:** invites expire after 14 days. A pending invite uses
  one of the PT's client places, and accepting needs a free place and a live
  trainer plan.
- **What the client limit counts:** a trainer plan's client limit is for
  in-person clients only — free (`in_person`) or upgraded (`client_pro`) —
  plus pending invites. Pro members a PT takes on don't use a place, so
  taking one on needs only a live trainer plan (see `countClientsOf` and
  `countsTowardClientLimit`).
- **Resending:** inviting the same email again replaces the old link.
- **Where they're stored:** invites live on the PT's users row
  (`clientInvites`). Only a hash of each link's code is stored, so the link
  is shown to the PT just once, when it's sent.
- **Releasing a client:** when a PT releases an in-person client (or loses
  them any other way — the PT is changed to a User, or their account is
  deleted), the client is moved onto a free trial (`NEXT_PUBLIC_TRIAL_DAYS`
  days, no card) in the same write, even if they've had a trial before, and
  emailed through SES: they've been released, their workout history stays
  (programmes their trainer ran with them are view only), and what Basic
  and Pro add. The trial records `fromInPerson` ({ ptUserId, releasedAt }),
  shown on the admin Users page. A failed email is logged ("Release email
  failed") but doesn't undo the release. See `src/lib/releaseClient.js`.
  All of their programmes are also set `readOnly: true` (viewable, but
  nobody can run, edit or delete them). From the programme's page the
  client can **Make editable** a user-led one (`POST
  /api/programs/[programId]/unlock`), which sets `adoptedAt` and counts it
  towards their plan's programme limit (5 on the trial and Basic);
  trainer-led ones stay read-only. A failure to lock programmes is logged
  ("Locking released client's programmes failed").
- **Paying members:** a paying member who accepts an invite has their own
  plan replaced, and isn't charged again.
- **Upgrading (Pro with your trainer):** an in-person client can upgrade
  from Plan & billing to the `client_pro` plan — everything Pro has, at
  Basic's monthly price — and stays with the same PT (still counted in the
  PT's client limit; the PT sees and can edit everything, including the
  programmes the client builds, badged "Built by client"). It's the only
  plan an in-person client can choose. Cancelling it, or a failed renewal,
  puts them back on the free `in_person` plan at the end of the paid month.
  If the PT releases them, they move to Basic for the rest of the month
  they've paid for (renewing at the same price), only the programmes the PT
  built become read-only, and they're emailed. The subscription records
  `fromClientPro` ({ ptUserId, releasedAt }).
- **A PT who doesn't pay:** when a PT's plan ends unpaid (a failed renewal,
  a cancellation running out, or the trainer trial ending) and anyone is
  linked to them, they get one month's grace (`TRAINER_GRACE_MONTHS`) from
  when it ended. If they only make a request after that month has already
  passed, the month starts then. The PT's users row records `trainerGrace`
  ({ endedAt, endsAt, startedAt, warnedAt }), and the PT is emailed a
  warning.
  - **During the grace month:** the PT and their clients carry on as normal
    (`accessFor` returns `inGrace` and `graceEndsAt`, with `paid` false),
    Trainer mode included, but the PT can't invite or take on clients until
    they pay. A red banner on the home and Trainer pages, and notices on the
    subscribe and billing pages, show the deadline.
  - **If they haven't paid by the end:** their row gets `deactivatedAt`,
    pending invites are cancelled, every client is released (as above, with
    `reason: "trainer_deactivated"`), and the PT is emailed. In-person
    clients move to a free trial. Upgraded clients keep `client_pro`,
    without a trainer, until the month they've paid for ends.
    `subscription.trainerLeft` is set and the plan is set to cancel, so it
    won't renew and can't be resumed. After that they must choose Basic or
    Pro at the full price.
  - **Paying again:** clears `trainerGrace` and `deactivatedAt`. Released
    clients have to be invited or taken on again.
  - **When the checks run:** every day in the daily billing job (see
    Plans & billing), and also on the PT's own requests and on every
    request from anyone linked to them (see `enforceTrainerPayment` and
    `followTrainer` in `src/lib/subscriptions.js`). So the warning email
    and the deadline don't depend on the PT signing in.

**Invite emails** are sent through SES from `EMAIL_FROM` (default
`Fit4 The Future <no-reply@f4tfonline.co.uk>`), and only when `APP_URL` is
set: that's the address the emailed link uses (it's never taken from the
request, which the sender controls). Without it, or if sending fails, the
PT is shown the link to send themselves. Replies go to the PT's own email
address (Reply-To). Invitees then sign up as usual, and Cognito emails
their sign-up code through the same SES domain (see above). To turn emails
on:

1. Set `APP_URL` in Amplify (App settings → Environment variables), e.g.
   `https://f4tfonline.co.uk` for `main`. A local dev server (`next dev`)
   doesn't need it — it emails links to whatever address you're using. `amplify.yml` passes `APP_URL`
   and `EMAIL_FROM` through to the server.
2. Let the app's IAM role (`grex-fitness-tracker`) send from the domain:

   ```
   aws iam put-role-policy --role-name grex-fitness-tracker --policy-name ses-send-invites \
     --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"ses:SendEmail","Resource":"arn:aws:ses:eu-west-2:560506968350:identity/f4tfonline.co.uk"}]}'
   ```

   For a local dev server, your own AWS profile needs the same permission.

## Programmes belong to users

Every programme has an `ownerUserId` (the owning user's Cognito sub) and
users only ever see their own. In Trainer mode a PT sees their own
clients plus users with no PT, can take an unassigned user on as a
client (sets `ptUserId` on that user's row), release them again, and
create/edit/delete programmes only for their own clients — they can't
see anyone assigned to another PT. Admins can manage any user's
programmes, and see each PT's clients (free and online) from Admin mode →
Users → Trainers, but they can't assign or change anyone's PT — only
trainers take clients on or invite them. Demoting a PT to Basic releases
all of their clients.

Programmes created before this change have no owner and won't show up
for anyone until assigned. Once `./aws/deploy.sh` has added the
`OwnerIndex` index, sign in once, then:

```
node --env-file=.env.production.local scripts/assign-programs-to-user.js you@example.com --dry-run
node --env-file=.env.production.local scripts/assign-programs-to-user.js you@example.com
```

That only sets `ownerUserId` — same programme IDs, so existing runs and
logged workouts stay attached. It warns if any other user has runs on
those programmes (they'd need their own programmes built by a PT).

## Plans & billing (payments simulated)

Everyone except admins needs a plan, chosen at sign-up or on `/subscribe`.
Members:

| Plan | Price | Programmes they build | Trainer & chat |
|---|---|---|---|
| Free trial | £0 for `NEXT_PUBLIC_TRIAL_DAYS` (12) days, once | 5 | — |
| Basic | £2.99/month | 5, + packs of 5 for £20 one-off | — |
| Pro | £10.99/month | unlimited | ✓ |

Personal trainers sign up themselves — "I'm a personal trainer" at sign-up
or on `/subscribe`. Starting the trainer trial or paying for a tier sets
their role to `pt`. Tiers are priced by client count (prices include VAT;
the other columns are rough monthly costs per PT, for reference):

| Tier | Clients | Price | AWS | Card fee | VAT (20%) | Kept |
|---|---|---|---|---|---|---|
| Trainer free trial | 10 | £0 for 12 days, once | | | | |
| Starter | 10 | £10 | ~£0.60 | £0.35 | £1.67 | ~£7.40 |
| Growth | 25 | £19 | ~£1.05 | £0.49 | £3.17 | ~£14.30 |
| Coach | 50 | £35 | ~£1.80 | £0.73 | £5.83 | ~£26.60 |
| Studio | 100 | £59 | ~£3.30 | £1.09 | £9.83 | ~£44.80 |

- The limit is checked whenever a client is taken on (Trainer mode, or an
  admin assigning a PT). A PT can only choose a tier with room for the
  clients they have; moving to a smaller tier happens at the end of the
  paid month, and the smaller limit applies from the moment it's booked.
- Trainer mode needs a live trainer plan. When a PT's plan ends they keep
  their clients but can't manage them, and can still release clients (on
  `/subscribe`) to fit a smaller tier.
- PTs only see trainer plans. A member who chooses a trainer tier
  becomes a PT straight away, and their member plan stops.
- One free trial per account, member or trainer.
- PTs who existed before trainer plans have no plan, so they're asked to
  choose one on their next visit.

The subscription lives on the user's row (`subscription`, `trialUsedAt`,
`extraProgrammeSlots`, `payments`). It's rolled forward whenever the user
next makes a request, and by the daily billing job (below) for people who
don't sign in. Trials end, paid months renew (charging the saved card) or
end if cancelled, a failed renewal blocks access until the card is updated,
and leaving Pro removes their trainer. Anyone whose plan runs out is
emailed once (see the plan-expired email below). Plans and prices: `src/lib/billing.js`.

### Daily billing job

A scheduled Lambda (in `aws/template.yml`) calls `POST /api/cron/billing`
every day at 07:00 UTC with the header `x-cron-secret`. The route
(`src/lib/billingJob.js`) picks up everyone with something due:

- a trial or paid month that has run out;
- a PT in their grace month;
- a PT whose plan has lapsed.

It then runs them through the same code as a request. So renewals are
charged, plan-expired emails go out, and PTs who haven't paid are warned
and, a month later, deactivated, all without anyone signing in.

**Plan-expired email.** Everyone whose plan runs out gets exactly one email
about it, whatever the reason, with the plans to choose from:

- **Trial over:** "Your … free trial has ended" (or the trainer trial
  version).
- **Renewal declined:** "Your … plan has expired", with a link to update
  their card.
- **Anything else:** a cancelled plan running out, an upgrade ending after
  their trainer's account closed, or an in-person client left without a
  trainer. They get "Your … plan has expired".

This includes plans that ran out before the email existed: the job picks
up anyone expired who hasn't had it yet. The email is recorded on the
subscription (`subscription.expiryEmailedAt`), so it goes once per plan. A
later plan that runs out gets its own email. A failed send sets
`expiryEmailFailedAt`, and the next daily run retries it.

Exceptions:

- PTs in their grace month or deactivated get those emails instead.
- An upgraded client whose payment fails keeps the app, so they get "Your
  Pro with your trainer payment didn't go through" instead. Each email
goes once, whether the job or a request gets there first. A failed PT
warning email is retried on the next run.

**Pro members waiting for a trainer.** Trainers are emailed about Pro
members who haven't got a trainer (the people Trainer mode lists under
Available):

- **When someone joins Pro** without a trainer, every trainer gets "<name>
  has joined Pro and needs a trainer", with a link to Trainer mode. This
  is sent straight away, not by the job.
- **Every day**, after billing, the job emails every trainer the list of
  members still waiting, longest first, with how long each has waited:
  "<name> — waiting 3 days (since 12 December 2026)". Nothing is sent on
  a day when nobody's waiting.

"Trainers" means PTs on a live trainer plan, not in their unpaid grace
month or deactivated. Admins aren't emailed. Waiting time runs from the
later of when they started their plan and when they last lost a trainer
(`unassignedAt`, set whenever a client is released). The job's log lists
each waiting member as `waiting for a trainer since <date>`, and the
summary has `trainerDigest` (`members`, `emailed`, `failed`). A failed
send is logged and not retried until the next day.

To turn it on, for each environment:

1. Make a secret of at least 32 characters, e.g. `openssl rand -hex 32`.
2. In Amplify (App settings → Environment variables), set `CRON_SECRET` to
   it, alongside `APP_URL`, and redeploy. `amplify.yml` passes it to the
   server. Without `CRON_SECRET` the route returns 404.
3. Deploy the stack with the app's address and the same secret:
   ```
   BILLING_JOB_URL=https://www.f4tfonline.co.uk BILLING_JOB_SECRET=<secret> ./aws/deploy.sh prod
   ```
   Use the address the site is actually served on. `https://f4tfonline.co.uk`
   redirects to `www.`, and a redirected POST arrives as a GET (405). The
   Lambda now reports a redirect, naming where it goes.
   This creates `<app>-billing-job` (a Lambda and an EventBridge rule).
   Later deploys keep these values unless you pass them again.
4. Check it: in the Lambda console, run `<app>-billing-job` with a test
   event. Its log shows the job's summary, e.g.
   `{"checked":3,"updated":1,"failed":0,"finished":true}`.

**Logs.** The Lambda's CloudWatch log group (`/aws/lambda/<app>-billing-job`)
has one line per user the job looked at, then the totals:

```
USER pt@example.com e6d2… [pt, pt_starter]: payment failed (£10.00: Your card was declined.) — Starter plan — monthly renewal; now past due (pt_starter); trainer plan not paid since 2026-12-14 — grace month started, clients released 2027-01-14 unless paid (3 linked); emailed: grace warning (clients will be released)
SUMMARY {"checked":2,"updated":1,"failed":0,"finished":true}
```

Search the log group for an email address or userId to see what happened
to someone. A failed email shows as `email FAILED: … (error)`. The same
lines are in the app's own logs as "Billing job user". The `curl` response
includes them too, as `users`.

The run stops after about 25 seconds (`finished: false`). Anyone left over
is picked up the next day, or when they next use the app.

**Payments are simulated** — `src/lib/payments.js` is the one place money
is taken; replace it with Stripe (and add webhooks for renewals). The card
form never sends the card number to the server, only brand / last 4 /
expiry. Test cards: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002`
is declined.

## Body measurements

Weight and tape measurements (neck, shoulders, chest, waist, hips, arms,
legs, calves) are logged at `/measurements`, one entry per user per day,
in the `*-body-measurements` table (`DYNAMODB_TABLE_MEASUREMENTS`).
Values are stored metric and shown in the user's profile units. Logging
a weight also updates the profile's current weight. Trends appear in the
Body section of Progress reports.

## Deleting users (Admin → Users)

Admins can permanently delete another user from their row's Profile
section. That removes their Cognito sign-in, programmes, programme runs,
logged workouts, body measurements, profile picture and users-table row,
and unassigns any clients they were training. It's safe to retry if it
fails part-way (the users row is deleted last).

The app's IAM role needs these permissions beyond the usual DynamoDB/S3 ones:

- `dynamodb:BatchWriteItem` on the `grex-fitness-tracker-*` tables
- `dynamodb:BatchGetItem` on the `grex-fitness-tracker-*` tables (Messages
  loads the latest message of each conversation in one batch)
- `cognito-idp:AdminDeleteUser` on the user pool(s):
  `arn:aws:cognito-idp:eu-west-2:<account-id>:userpool/<pool-id>`
