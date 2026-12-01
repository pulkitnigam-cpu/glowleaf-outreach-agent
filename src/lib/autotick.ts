// Backup timer: while someone has a campaign page open, run the timer (Gmail polling, reminders,
// no-response, summary) at most once a minute. The cron job remains the main trigger; this only
// makes sure the agent keeps working during a demo even if the cron isn't set up or is late.
import { q } from "./db";
import { runTick } from "./tick";

export async function maybeTick(): Promise<boolean> {
  const won = await q(
    `insert into app_state (key, at) values ('tick', now())
     on conflict (key) do update set at = now() where app_state.at < now() - interval '55 seconds'
     returning key`,
  );
  if (!won.length) return false;
  await runTick();
  return true;
}
