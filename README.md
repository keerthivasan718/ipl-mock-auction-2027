# IPL Mock Auction

A real-time IPL auction room for franchise owners and a Host. The app keeps the existing player list and shares auction progress through Supabase.

## Features

- Create separate auction rooms with private 10-character invite codes; new rooms include the 16-player LSG starting squad (₹83.55 Cr spent, ₹46.45 Cr remaining), while existing rooms stay unchanged.
- The room creator becomes Host. Up to 10 members, including anonymous guest sessions, can claim franchises; other members can watch.
- Host-controlled auction start, pause/resume, and adjustable 5–60 second bidding countdown.
- Host-only pause/resume, skip, reset, owner management, and announcements.
- Franchise owners can place validated bids for their claimed team; they cannot directly write shared room state.
- Searchable player directory with set and auction-status filters.
- Franchise dashboard with combined purse and roster summaries, live squad-capacity bars, search/sort filters, and saved card/compact layouts.
- Live sold/unsold, bid-count, spend, highest-sale, and top-spender summaries.
- Synthesized bid and team-win sounds, optional voice calls, and a team sound-check panel.
- Recent accepted-bid history and downloadable CSV results.
- Shared host announcements and a responsive live auction dashboard.
- Unsold-player selection and a separate unsold auction round.
- Host can archive a finished room without deleting its results; archived rooms remain viewable but read-only.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the Supabase project. Use a publishable/anon key only; never put a Supabase secret key in frontend environment variables.
4. Run the SQL files in the Supabase SQL editor in this order:
   1. `auction-room-state.sql`
   2. `auction-auth-setup.sql`
   3. `fix-shuffled-player-overseas-validation.sql`
   4. `unsold_auction.sql`
   5. `multi-room-auctions.sql`
   6. `late-team-join-and-co-owners.sql` to enable late team selection and co-ownership.
   7. `archive-auction-rooms.sql` to let Hosts archive finished rooms while retaining read-only results.
5. In Supabase Auth settings, enable anonymous sign-ins so guests can create rooms, host auctions, join rooms, and claim franchises. Configure CAPTCHA/rate limits before opening guest access publicly.
6. Start the app with `npm run dev`.

When updating an existing Supabase project, run `multi-room-auctions.sql` after the earlier scripts, then run `late-team-join-and-co-owners.sql` and `archive-auction-rooms.sql`. These add room-scoped memberships and auctions, disable the old single-room RPCs, enable co-ownership and late team claims, and provide read-only room archiving. Existing team claims in the old room are not carried into a new room.

## Roles and controls

- **Host:** the signed-in user, including an anonymous guest, who creates a room. May start, pause/resume, and reset the auction; set the bid timer; manage franchise claims; and publish announcements. Team purses and open roster slots update automatically from auction purchases. Guest Host access is tied to that browser's saved session.
- **Franchise owner:** a room member who claims a team before or after the Host starts. Multiple members can co-own a team and share its purse, squad, and bids. Registered accounts and signed guest sessions can claim and bid. The database validates the team, bid increment, purse, squad capacity, and overseas-player limit.
- **Viewer:** a signed-in member or guest who joins with the invite link/code. Viewers can watch without selecting a team.

Guests can participate and host without an email or password, but their identity is temporary and tied to the current browser session. Keep the same browser session to retain access to guest-hosted rooms; use a registered account for reliable access across devices.

The Host chooses a timer from 5 to 60 seconds before or during the auction. Every valid bid and each next player restart the countdown. On the Team Overview page, use **Export CSV** to download bid events, completed sales, and unsold players.

## Validation

Run `npm run build` to create the production frontend bundle.

## Deploy to Vercel

1. Import the repository in Vercel and keep the Vite defaults: build command `npm run build`, output directory `dist`.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Vercel environment variables for Preview and Production. Use the project's publishable/anon key only; never add a secret key.
3. In Supabase Auth URL Configuration, set the Vercel production URL as the Site URL and add your Vercel Preview/Production URLs to the redirect allow list.
4. Confirm the SQL setup completed, anonymous sign-ins are enabled, and `auction_room_state` is in the `supabase_realtime` publication before testing two browser sessions.

After changing Vercel environment variables, redeploy so they are included in the frontend build.

The deployed app and its Vercel environment variables must use the same Supabase project where the SQL setup was applied. This workspace currently uses project `bdqzerbyrlrqiegfrdgf`; do not use the older `ohfcrxelkhrdkxlbyrsk` project for room creation or SQL setup.

To invite others, the Host can share the invite link or 10-character join code. Players open the same deployed Vercel URL, continue as a guest or sign in, and enter the code under **Join an auction**. A `localhost` link is only reachable on the Host's own computer; in local development the copy button copies the code instead.
