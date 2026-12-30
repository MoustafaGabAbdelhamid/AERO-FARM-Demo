// The work beside the requests: satellite pictures, push messages and daily checks. Its list of jobs is in
// the database, so nothing is lost when it stops: it goes on where it was.
import { owner } from "./db.ts";
import { nightlyBackup } from "./backup.ts";
import { keepError } from "./errors.ts";
import { removeFiles } from "./files.ts";
import { readWeek } from "./satellite.ts";

const LOOK_EVERY_MS = Number(process.env.WORKER_EVERY_MS ?? 15_000);
const DAILY_AT_UTC = 16; // 18:00 in Egypt in winter: the pictures of the day are there

let stopping = false;

/** Every farm whose pictures were asked for: its weeks one by one, then all of them shown together. */
export async function getPictures(): Promise<void> {
  while (!stopping) {
    const [claimed] = await owner("select public.sat_claim() as job");
    const job = claimed!.job as { farm: string; weeks: string[] } | null;
    if (!job) return;
    try {
      for (const week of job.weeks) {
        if (stopping) return void (await owner("update public.sat_jobs set busy_until = null where farm_id = $1", [job.farm]));
        const result = await readWeek(job.farm, week);
        console.log(`pictures: ${job.farm} ${week} ${result}`);
        await owner("select public.sat_week_done($1, $2)", [job.farm, week]);
      }
      const [shown] = await owner("select public.sat_finish($1) as weeks", [job.farm]);
      await owner("select public.sat_job_done($1, $2)", [job.farm, shown!.weeks]);
    } catch (e) {
      console.error("pictures:", job.farm, e);
      void keepError("worker", e, "pictures");
      await owner("select public.sat_job_failed($1)", [job.farm]); // again in a minute, at most 6 times until tomorrow
    }
  }
}

/** Sends what is waiting to Expo, which brings it to the phones. */
export async function sendPushes(): Promise<void> {
  for (const row of await owner("select id, messages, tries from private.push_queue order by id limit 20")) {
    try {
      const res = await fetch(process.env.PUSH_TO ?? "https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(row.messages),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`push ${res.status}`);
      // One answer for each message, in the same order. A phone without the app any more leaves the list.
      const { data } = (await res.json().catch(() => ({}))) as { data?: { status: string; details?: { error?: string } }[] };
      const gone = (data ?? []).flatMap((d, i) => (d.details?.error === "DeviceNotRegistered" ? [(row.messages as { to: string }[])[i]!.to] : []));
      if (gone.length > 0) await owner("delete from public.push_tokens where token = any($1)", [gone]);
      await owner("delete from private.push_queue where id = $1", [row.id]);
    } catch (e) {
      console.error("push:", (e as Error).message);
      // An alert from yesterday is no news: give up after a while.
      await owner("with x as (update private.push_queue set tries = tries + 1 where id = $1 returning id, tries) delete from private.push_queue q using x where q.id = x.id and x.tries >= 20", [row.id]);
      return;
    }
  }
}

/** Photos of a report that was never sent. A phone without a signal may still send it, so they wait a month. */
export async function removeUnusedPhotos(): Promise<void> {
  const old = await owner("select path from private.files f where kind = 'photo' and created_at < now() - interval '30 days' and not exists (select 1 from public.inspection_photos ip where ip.photo_path = f.path)");
  await removeFiles("photo", old.map((f) => f.path));
}

/** Once a day, also when the backend was off at that hour: looks for new pictures of every farm. */
export async function daily(now = new Date()): Promise<boolean> {
  const day = new Date(now.getTime() - DAILY_AT_UTC * 3_600_000).toISOString().slice(0, 10); // the day changes at that hour
  const [first] = await owner("insert into upkeep.days (day) values ($1) on conflict do nothing returning day", [day]);
  if (!first) return false;
  await owner("update public.sat_jobs set state = 'waiting', tries = 0, busy_until = null, asked_at = now() where state in ('done', 'failed') and farm_id in (select id from public.farms where archived_at is null)");
  await owner(`delete from login.session where "expiresAt" < now()`);
  await owner("delete from upkeep.days where day < $1::date - 60", [day]);
  await removeUnusedPhotos();
  await owner("select private.tidy_squares()");
  await owner("delete from upkeep.changes where at < now() - interval '60 days'");
  await owner("delete from upkeep.errors where last_at < now() - interval '90 days'");
  await nightlyBackup(now);
  return true;
}

/** Starts the rounds; the answer stops them and waits for the running one. */
export function startWorker(): () => Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  let wake: () => void = () => {};
  const round = async (name: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (e) {
      console.error(`worker: ${name}`, e);
      void keepError("worker", e, name);
    }
  };
  const running = (async () => {
    while (!stopping) {
      await round("daily", daily);
      await round("push", sendPushes);
      await round("pictures", getPictures);
      if (stopping) break;
      await new Promise<void>((r) => {
        wake = r;
        timer = setTimeout(r, LOOK_EVERY_MS);
      });
    }
  })();
  console.log("worker: started");
  return async () => {
    stopping = true;
    clearTimeout(timer);
    wake();
    await Promise.race([running, new Promise((r) => setTimeout(r, 8_000))]);
  };
}
