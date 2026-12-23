// Everything the admin screens read and change. The database lets only an active admin
// do these things (row-level security and admin checks inside the functions).
import { supabase } from "@/lib/supabase";
import type { Role } from "@/features/auth/authStore";
import type { KmlParcel } from "./kml";

export type NamedRow = { id: number; nameEn: string; nameAr: string };
export type FarmRow = { id: string; name: string; governorate: string; governorateAr: string; parcelCount: number; areaFeddan: number };
export type ParcelRow = { id: string; farmId: string; name: string; cropEn: string | null; cropId: number | null; areaFeddan: number };
export type Person = { id: string; fullName: string; username: string; role: Role; phone: string | null; isActive: boolean; createdAt: string };
export type Assignment = { id: string; farmId: string; parcelId: string | null };
/** A login made or reset by the admin. The password is shown once. */
export type NewLogin = { profileId: string; username: string; password: string };

/** The error a server function answered with ({ error: "..." }), or "offline". */
async function functionError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.json();
      return typeof body?.error === "string" ? body.error : "server_error";
    } catch {
      return "server_error";
    }
  }
  return "offline";
}

export type ImportProgress = { step: "shapes" | "squares" | "done"; done: number; total: number };

async function rpcOk(fn: string, params: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc(fn, params);
  if (error) throw error;
  return data;
}

/** Try again up to 2 more times (a slow moment or a short network drop shouldn't stop a big import). */
async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await work();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw last;
}

/** Where the cloud is with a farm's satellite pictures. */
export type PictureJob = {
  state: "waiting" | "reading" | "done" | "failed";
  done: number; // weeks read so far
  total: number;
  newWeeks: number | null; // what the last finished round added
  finishedAt: string | null;
};
export const jobActive = (job: PictureJob | null | undefined) => job?.state === "waiting" || job?.state === "reading";


/** Removes a farm that could not be finished (its parcels and squares go with it) and its KML file. */
async function undoFarm(farmId: string, kmlPath: string) {
  await supabase.from("farms").delete().eq("id", farmId);
  await supabase.storage.from("farm-kml").remove([kmlPath]);
}

export const adminRepo = {
  async governorates(): Promise<NamedRow[]> {
    const { data, error } = await supabase.from("governorates").select("id, name_en, name_ar").order("name_en");
    if (error) throw error;
    return (data ?? []).map((r) => ({ id: r.id, nameEn: r.name_en, nameAr: r.name_ar }));
  },

  async crops(): Promise<NamedRow[]> {
    const { data, error } = await supabase.from("crops").select("id, name_en, name_ar").order("name_en");
    if (error) throw error;
    return (data ?? []).map((r) => ({ id: r.id, nameEn: r.name_en, nameAr: r.name_ar }));
  },

  async parcels(): Promise<ParcelRow[]> {
    const { data, error } = await supabase.from("parcel_shapes").select("id, farm_id, name, crop_id, crop_en, area_feddan").order("name");
    if (error) throw error;
    return (data ?? []).map((r) => ({
      id: r.id,
      farmId: r.farm_id,
      name: r.name,
      cropEn: r.crop_en,
      cropId: r.crop_id ?? null,
      areaFeddan: Number(r.area_feddan ?? 0),
    }));
  },

  async farms(): Promise<FarmRow[]> {
    const [{ data: farms, error }, parcels] = await Promise.all([
      supabase.from("farms").select("id, name, governorates(name_en, name_ar)").order("name"),
      adminRepo.parcels(),
    ]);
    if (error) throw error;
    return (farms ?? []).map((f) => {
      const mine = parcels.filter((p) => p.farmId === f.id);
      return {
        id: f.id,
        name: f.name,
        governorate: (f.governorates as unknown as { name_en: string } | null)?.name_en ?? "",
        governorateAr: (f.governorates as unknown as { name_ar: string } | null)?.name_ar ?? "",
        parcelCount: mine.length,
        areaFeddan: mine.reduce((s, p) => s + p.areaFeddan, 0),
      };
    });
  },

  /**
   * Adds a farm in short steps (the cloud stops any one request after 8 seconds):
   *   1. keep the original KML in Storage, then save the farm and its parcel shapes;
   *   2. build each parcel's 10 m squares, one parcel per request;
   *   3. ask the cloud for the real satellite pictures of the last 13 weeks (see askForPictures).
   * onProgress tells the screen how far it is. If step 1 or 2 fails, nothing is kept.
   * If step 3 fails, the farm is kept; the pictures can be asked for on its screen.
   */
  async importFarm(args: {
    kmlText: string;
    farmName: string;
    governorateId: number;
    parcels: (KmlParcel & { cropId: number | null })[];
    onProgress?: (p: ImportProgress) => void;
  }): Promise<string> {
    const progress = args.onProgress ?? (() => {});
    const safe = args.farmName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "farm";
    const path = `${Date.now()}-${safe}.kml`;

    progress({ step: "shapes", done: 0, total: 1 });
    const { error: uploadError } = await supabase.storage
      .from("farm-kml")
      .upload(path, new TextEncoder().encode(args.kmlText), { contentType: "application/vnd.google-earth.kml+xml" });
    if (uploadError) throw uploadError;
    const { data, error } = await supabase.rpc("admin_import_farm", {
      p_governorate: args.governorateId,
      p_farm_name: args.farmName.trim(),
      p_kml_path: path,
      p_parcels: args.parcels.map((p) => ({ name: p.name, crop_id: p.cropId, geometry: p.geometry })),
    });
    if (error) {
      await supabase.storage.from("farm-kml").remove([path]); // don't keep a file for a farm that wasn't made
      throw error;
    }
    const farmId = (data as { farm: string }).farm;

    const { data: saved, error: savedError } = await supabase
      .from("parcels")
      .select("id")
      .eq("farm_id", farmId)
      .order("name");
    if (savedError || !saved) {
      await undoFarm(farmId, path);
      throw savedError ?? new Error("parcels not found");
    }

    // 2. Squares, one parcel at a time.
    try {
      for (let i = 0; i < saved.length; i++) {
        progress({ step: "squares", done: i, total: saved.length });
        await withRetry(() => rpcOk("admin_build_pixels", { p_parcel: saved[i].id }));
      }
    } catch (e) {
      await undoFarm(farmId, path);
      throw e;
    }

    // 3. The real satellite pictures: the cloud gets them by itself from here.
    await withRetry(() => adminRepo.askForPictures(farmId)).catch(() => {});
    progress({ step: "done", done: 1, total: 1 });
    return farmId;
  },

  /** The cloud gets the farm's new satellite pictures by itself; the app can be closed. */
  async askForPictures(farmId: string): Promise<void> {
    await rpcOk("admin_get_pictures", { p_farm: farmId });
  },

  async pictureJob(farmId: string): Promise<PictureJob | null> {
    const { data, error } = await supabase
      .from("sat_jobs")
      .select("state, todo, weeks_total, new_weeks, finished_at")
      .eq("farm_id", farmId)
      .maybeSingle();
    if (error) throw error;
    return data
      ? { state: data.state, done: data.weeks_total - data.todo.length, total: data.weeks_total, newWeeks: data.new_weeks, finishedAt: data.finished_at }
      : null;
  },

  async people(): Promise<Person[]> {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, username, role, phone, is_active, created_at")
      .order("full_name");
    if (error) throw error;
    return (data ?? []).map((p) => ({
      id: p.id,
      fullName: p.full_name,
      username: p.username,
      role: p.role,
      phone: p.phone,
      isActive: p.is_active,
      createdAt: p.created_at,
    }));
  },

  /** A new person with a username and a starting password made by the server (shown once). */
  async createPerson(person: { fullName: string; role: Role; username: string; phone?: string }): Promise<NewLogin> {
    const { data, error } = await supabase.functions.invoke("manage-person", {
      body: {
        action: "create",
        person: {
          fullName: person.fullName.trim(),
          role: person.role,
          username: person.username.trim().toLowerCase(),
          phone: person.phone?.trim() || undefined,
        },
      },
    });
    if (error) throw new Error(await functionError(error));
    return data as NewLogin;
  },

  /** A new password for someone who forgot it. The old one stops working and they are logged out. */
  async newPassword(profileId: string): Promise<NewLogin> {
    const { data, error } = await supabase.functions.invoke("manage-person", { body: { action: "reset", profileId } });
    if (error) throw new Error(await functionError(error));
    return data as NewLogin;
  },

  async setActive(profileId: string, isActive: boolean): Promise<void> {
    const { error } = await supabase.from("profiles").update({ is_active: isActive }).eq("id", profileId);
    if (error) throw error;
  },

  async assignments(profileId: string): Promise<Assignment[]> {
    const { data, error } = await supabase.from("assignments").select("id, farm_id, parcel_id").eq("profile_id", profileId);
    if (error) throw error;
    return (data ?? []).map((a) => ({ id: a.id, farmId: a.farm_id, parcelId: a.parcel_id }));
  },

  /** parcelId null = the whole farm (not allowed for farm owners; the database refuses it). */
  async assign(profileId: string, farmId: string, parcelId: string | null): Promise<void> {
    const { data: me } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("assignments")
      .insert({ profile_id: profileId, farm_id: farmId, parcel_id: parcelId, assigned_by: me.user?.id });
    if (error) throw error;
  },

  async unassign(assignmentId: string): Promise<void> {
    const { error } = await supabase.from("assignments").delete().eq("id", assignmentId);
    if (error) throw error;
  },

  /** A new sensor box on a parcel. The key is shown ONCE; only its hash is stored. */
  async createSensor(parcelId: string, name: string): Promise<{ deviceId: string; deviceKey: string }> {
    const { data, error } = await supabase.rpc("admin_create_device", { p_parcel: parcelId, p_name: name.trim() });
    if (error) throw error;
    const row = (data as { device_id: string; device_key: string }[])[0];
    return { deviceId: row.device_id, deviceKey: row.device_key };
  },

  async newSensorKey(deviceId: string): Promise<string> {
    const { data, error } = await supabase.rpc("admin_new_device_key", { p_device: deviceId });
    if (error) throw error;
    return data as string;
  },

  async setSensorActive(deviceId: string, isActive: boolean): Promise<void> {
    const { error } = await supabase.from("devices").update({ is_active: isActive }).eq("id", deviceId);
    if (error) throw error;
  },

  async renameSensor(deviceId: string, name: string): Promise<void> {
    const { error } = await supabase.from("devices").update({ name: name.trim() }).eq("id", deviceId);
    if (error) throw error;
  },

  /** Removes a sensor box and everything it sent. */
  async deleteSensor(deviceId: string): Promise<void> {
    const { error } = await supabase.from("devices").delete().eq("id", deviceId);
    if (error) throw error;
  },

  /** Name and phone only: the role and username stay as they were made (the database refuses). */
  async updatePerson(profileId: string, details: { fullName: string; phone: string }): Promise<void> {
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: details.fullName.trim(), phone: details.phone.trim() || null })
      .eq("id", profileId);
    if (error) throw error;
  },

  /** Removes a person and their login. Refused ("has_history") for someone who sent reports. */
  async deletePerson(profileId: string): Promise<void> {
    const { error } = await supabase.functions.invoke("manage-person", { body: { action: "delete", profileId } });
    if (error) throw new Error(await functionError(error));
  },

  /** Gives several parcels of one farm at once; parcelIds null = the whole farm. */
  async assignMany(profileId: string, farmId: string, parcelIds: string[] | null): Promise<void> {
    const { data: me } = await supabase.auth.getUser();
    const rows = (parcelIds ?? [null]).map((parcelId) => ({
      profile_id: profileId,
      farm_id: farmId,
      parcel_id: parcelId,
      assigned_by: me.user?.id,
    }));
    const { error } = await supabase.from("assignments").insert(rows);
    if (error) throw error;
  },

  async renameFarm(farmId: string, name: string): Promise<void> {
    const { error } = await supabase.from("farms").update({ name: name.trim() }).eq("id", farmId);
    if (error) throw error;
  },

  /** A parcel's name and crop (cropId null = nothing planted). Its shape comes from the KML file. */
  async updateParcel(parcelId: string, details: { name: string; cropId: number | null }): Promise<void> {
    const { error } = await supabase.from("parcels").update({ name: details.name.trim(), crop_id: details.cropId }).eq("id", parcelId);
    if (error) throw error;
  },

  /**
   * Deletes a farm with everything on it, in short steps (a big farm has too many rows for one
   * request), then its KML file and its report photos. onProgress counts the steps.
   */
  async deleteFarm(farmId: string, onProgress?: (steps: number) => void): Promise<void> {
    const [{ data: farm }, { data: reports }] = await Promise.all([
      supabase.from("farms").select("kml_path").eq("id", farmId).maybeSingle(),
      supabase.from("inspection_list").select("photo_paths").eq("farm_id", farmId),
    ]);
    const photos = (reports ?? []).flatMap((r: { photo_paths: string[] | null }) => r.photo_paths ?? []);
    for (let steps = 1; steps < 500; steps++) {
      const result = await withRetry(() => rpcOk("admin_delete_farm_step", { p_farm: farmId }));
      onProgress?.(steps);
      if (result === "done") break;
    }
    // The files are only removed once the farm is gone; a file left behind is harmless.
    if (farm?.kml_path) await supabase.storage.from("farm-kml").remove([farm.kml_path]);
    if (photos.length > 0) await supabase.storage.from("inspection-photos").remove(photos);
  },
};
