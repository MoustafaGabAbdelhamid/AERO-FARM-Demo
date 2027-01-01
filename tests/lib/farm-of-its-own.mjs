// A small farm for one test, with its own owner and moderator, so that no other test is disturbed.
import { border } from "../made-up/data.mjs";
import { visit } from "../made-up/visit.mjs";
import { sql } from "./copy-ours.mjs";
import { login } from "./server.mjs";

const DAY = 86_400_000;
export const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const mondayOf = (day) => {
  const d = new Date(`${day}T00:00:00Z`);
  return new Date(d - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
};

let place = 0;
export async function farmOfItsOwn({ parcels = 1, owners = 1 } = {}) {
  const admin = await login("admin.one");
  const name = `مزرعة اختبار ${crypto.randomUUID().slice(0, 6)}`;
  const crop = (await admin.crops()).find((c) => c.name === "Wheat").id;
  const at = [28.2 + (process.pid % 50) / 100, 22.1 + place++ / 50];
  const farm = await admin.addFarm({ name, governorate: (await admin.governorates())[0].id, parcels: Array.from({ length: parcels }, (_, i) => ({ name: `أرض ${i + 1}`, crop_id: crop, geometry: border(at, [[i * 7, 0], [i * 7 + 6, 0], [i * 7 + 6, 6], [i * 7, 6]]) })) });
  const mine = (await admin.parcels()).filter((p) => p.farm === farm).sort((a, b) => a.name.localeCompare(b.name));
  const person = async (role, parcel) => {
    const username = `t.${crypto.randomUUID().slice(0, 8)}`;
    const made = await admin.addPerson({ fullName: `${role} for a test`, role, username });
    await admin.give(made.profileId, farm, parcel);
    const me = await login(username, made.password);
    await me.choosePassword("their-own-choice");
    return Object.assign(me, { username });
  };
  return {
    id: farm,
    name,
    admin,
    parcels: mine.map((p) => p.id),
    owners: await Promise.all(Array.from({ length: owners }, () => person("farm_owner", mine[0].id))),
    person,
    /**
     * Visits on a parcel of this farm, as a suggestion that the admin accepts. The suggestion goes straight into
     * the database, so that the farm needs no moderator of its own. squares: [{ x, y }].
     */
    async visit(inspector, parcel, squares, photos = 1) {
      const moderator = { send: async (method, path, { reason, squares: s }) => sql(`insert into public.suggestions (parcel_id, made_by, reason, squares) select '${parcel}', id, '${reason}', '${JSON.stringify(s)}' from public.profiles where username = 'moderator.one';`) };
      return visit(admin, moderator, inspector, squares.map(({ x, y }) => ({ parcel, x, y, photos })));
    },
    /** The squares of a parcel, straight from the database: the admin doesn't see results. */
    squares: async (parcel) => JSON.parse(sql(`select coalesce(json_agg(json_build_object('x', pixel_x, 'y', pixel_y) order by pixel_x, pixel_y), '[]') from public.parcel_pixels where parcel_id = '${parcel}';`)),
    /** A picture of that day with this state on every parcel ("no_data": clouds). The alerts follow, as after the worker. */
    picture(day, state, score = state === "healthy" ? 80 : 40) {
      const withScore = state === "no_data" ? "null" : score;
      sql(`with run as (insert into public.weekly_runs (farm_id, week_start, picture_date, source) values ('${farm}', '${mondayOf(day)}', '${day}', 'ndvi_rule') returning id),
             s as (insert into public.parcel_status (run_id, parcel_id, horizon, status, score, main_cause, pixel_count, no_data_share)
               select run.id, p.id, h, '${state}', case when h = 'now' then ${withScore}::real end, ${state === "not_healthy" ? "'water'" : "null"}, 36, ${state === "no_data" ? 1 : 0}
               from run, public.parcels p, unnest(enum_range(null::public.horizon)) h where p.farm_id = '${farm}' returning 1)
           insert into public.pixel_results (run_id, parcel_id, pixel_x, pixel_y, now, week_1, week_2, score, cause)
             select run.id, x.parcel_id, x.pixel_x, x.pixel_y, '${state}', '${state}', '${state}', ${withScore}, ${state === "not_healthy" ? "'water'" : "null"} from run, public.parcel_pixels x join public.parcels p on p.id = x.parcel_id where p.farm_id = '${farm}';
           select private.make_parcel_alerts(null, array(select id from public.parcels where farm_id = '${farm}'));`);
    },
  };
}
