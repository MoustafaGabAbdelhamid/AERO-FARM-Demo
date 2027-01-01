// Everything the admin screens read and change. The backend lets only an active admin do these things, and
// the access rules in the database check it again.
import type { Role } from "@/features/auth/authStore";
import { api } from "@/lib/api";
import { lists, type NamedRow } from "@/lib/lists";
import { both, guessEnglish } from "@/lib/names";
import { make } from "@/lib/offline/outbox";
import type { KmlParcel } from "./kml";

export type { NamedRow };
// name: with its English, for showing. nameAr: as it was typed, for changing. nameEn: null = the app writes it itself.
type Names = { name: string; nameAr: string; nameEn: string | null };
export type FarmRow = Names & { id: string; archivedAt: string | null; createdAt: string; governorate: string; governorateAr: string; parcelCount: number; areaFeddan: number };
export type ParcelRow = Names & { id: string; farmId: string; cropEn: string | null; cropId: number | null; areaFeddan: number };
export type Person = { id: string; fullName: string; nameAr: string; nameEn: string | null; username: string; role: Role; phone: string | null; isActive: boolean; createdAt: string; lastLogin: string | null; mustChoosePassword: boolean };
export type Assignment = { id: string; farmId: string; parcelId: string | null };
/** A login made or reset by the admin. The password is shown once. */
export type NewLogin = { profileId: string; username: string; password: string };

/** Where the backend is with a farm's satellite pictures. */
export type PictureJob = {
  state: "waiting" | "reading" | "done" | "failed";
  done: number; // weeks read so far
  total: number;
  newWeeks: number | null; // what the last finished round added
  finishedAt: string | null;
};
/** What needs the admin's care: a farm without its pictures, a missing backup. */
export type Warnings = { farmsWithoutPictures: { id: string; name: string }[]; backup: { missing: boolean; last: string | null } };
/** The people the admin manages, on the dashboard and on the People page: switched on, and no admin. */
export const managedPeople = (everyone: Person[]) => everyone.filter((p) => p.role !== "admin" && p.isActive);
export type ArchiveInfo = { people: number; reports: number; openRequests: number; archivedAt: string | null; nameTaken: boolean };
export type CropResult = "now" | "next";
export type CropChange = { id: string; from: number | null; to: number | null; madeAt: string; madeBy: string | null; canUndo: boolean };
export const jobActive = (job: PictureJob | null | undefined) => job?.state === "waiting" || job?.state === "reading";


/** The admin's English for a name, or null when it is the same as the app's own. */
const ownEnglish = (arabic: string, english: string) => (english.trim() && english.trim() !== guessEnglish(arabic) ? english.trim() : null);

export const adminRepo = {
  governorates: async (): Promise<NamedRow[]> => (await lists()).governorates,
  crops: async (): Promise<NamedRow[]> => (await lists()).crops,
  parcels: async (): Promise<ParcelRow[]> => (await api.get<{ parcels: Omit<ParcelRow, "nameAr">[] }>("/admin/parcels")).parcels.map((p) => ({ ...p, nameAr: p.name, name: both(p.name, p.nameEn) })),

  async farms(): Promise<FarmRow[]> {
    const { farms } = await api.get<{ farms: { id: string; name: string; nameEn: string | null; archivedAt: string | null; createdAt: string; governorateEn: string | null; governorateAr: string | null; parcels: number; areaFeddan: number }[] }>("/farms");
    return farms.map((f) => ({ id: f.id, name: both(f.name, f.nameEn), nameAr: f.name, nameEn: f.nameEn, archivedAt: f.archivedAt, createdAt: f.createdAt, governorate: f.governorateEn ?? "", governorateAr: f.governorateAr ?? "", parcelCount: f.parcels, areaFeddan: f.areaFeddan }));
  },

  /** Adds a farm with its parcels and their 10 m squares, all or nothing. Its satellite pictures then come by themselves. */
  importFarm: async (args: { kmlText: string; farmName: string; governorateId: number; parcels: (KmlParcel & { cropId: number | null })[] }): Promise<string> =>
    (
      await api.post<{ farm: string }>(
        "/admin/farms",
        { name: args.farmName.trim(), governorate: args.governorateId, kml: args.kmlText, parcels: args.parcels.map((p) => ({ name: p.name, crop_id: p.cropId, geometry: p.geometry })) },
        true,
      )
    ).farm,

  /** The backend gets the farm's new satellite pictures by itself; the app can be closed. */
  askForPictures: (farmId: string) => api.post(`/admin/farms/${farmId}/pictures`),
  pictureJob: async (farmId: string): Promise<PictureJob | null> => (await api.get<{ job: PictureJob | null }>(`/admin/farms/${farmId}/pictures`)).job,

  warnings: async (): Promise<Warnings> => {
    const { warnings } = await api.get<{ warnings: Omit<Warnings, "farmsWithoutPictures"> & { farmsWithoutPictures: { id: string; name: string; nameEn: string | null }[] } }>("/admin/warnings");
    return { ...warnings, farmsWithoutPictures: warnings.farmsWithoutPictures.map((f) => ({ id: f.id, name: both(f.name, f.nameEn) })) };
  },

  people: async (): Promise<Person[]> => (await api.get<{ people: Omit<Person, "nameAr">[] }>("/people")).people.map((p) => ({ ...p, nameAr: p.fullName, fullName: both(p.fullName, p.nameEn) })),

  /** A new person with a username and a starting password made by the backend (shown once). */
  createPerson: (person: { fullName: string; role: Role; username: string; phone?: string }) =>
    api.post<NewLogin>("/admin/people", { fullName: person.fullName.trim(), role: person.role, username: person.username.trim().toLowerCase(), phone: person.phone?.trim() || null }),

  /** A new password for someone who forgot it. The old one stops working and they are logged out. */
  newPassword: (profileId: string) => api.post<NewLogin>(`/admin/people/${profileId}/password`),
  setActive: (profileId: string, isActive: boolean) => api.patch(`/admin/people/${profileId}`, { active: isActive }),

  /** Name and phone only: the role and username stay as they were made. */
  updatePerson: (profileId: string, details: { fullName: string; english: string; phone: string }) =>
    api.patch(`/admin/people/${profileId}`, { fullName: details.fullName.trim(), nameEn: ownEnglish(details.fullName, details.english), phone: details.phone.trim() || null }),


  assignments: async (profileId: string): Promise<Assignment[]> =>
    (await api.get<{ access: { id: string; farm: string; parcel: string | null }[] }>(`/access?person=${profileId}`)).access.map((a) => ({ id: a.id, farmId: a.farm, parcelId: a.parcel })),
  /** Every access there is: who follows which farm or parcel. */
  everyAccess: async () => (await api.get<{ access: { person: string; farm: string; parcel: string | null }[] }>("/access")).access,
  /** How much each person can see: whole farms and single parcels. Who isn't in it sees nothing. */
  allAccess: async (): Promise<Map<string, { farms: number; parcels: number }>> => {
    const { access } = await api.get<{ access: { person: string; parcel: string | null }[] }>("/access");
    const out = new Map<string, { farms: number; parcels: number }>();
    for (const a of access) {
      const has = out.get(a.person) ?? { farms: 0, parcels: 0 };
      out.set(a.person, a.parcel ? { ...has, parcels: has.parcels + 1 } : { ...has, farms: has.farms + 1 });
    }
    return out;
  },
  /** Gives several parcels of one farm at once; parcelIds null = the whole farm (never to a farm owner). */
  assignMany: (profileId: string, farmId: string, parcelIds: string[] | null) => api.post(`/admin/people/${profileId}/access`, { farm: farmId, parcels: parcelIds }),
  /** The open requests an inspector would lose with this access, and who else could take them. */
  openRequestsOf: async (assignmentId: string): Promise<{ open: number; others: { id: string; name: string }[] }> => {
    const a = await api.get<{ open: number; others: { id: string; fullName: string; nameEn: string | null }[] }>(`/admin/access/${assignmentId}/requests`);
    return { open: a.open, others: a.others.map((o) => ({ id: o.id, name: both(o.fullName, o.nameEn) })) };
  },
  /** The inspectors who may go to this parcel. */
  whoCanVisit: async (parcelId: string): Promise<{ id: string; name: string }[]> =>
    (await api.get<{ inspectors: { id: string; fullName: string; nameEn: string | null }[] }>(`/admin/parcels/${parcelId}/inspectors`)).inspectors.map((p) => ({ id: p.id, name: both(p.fullName, p.nameEn) })),
  /** requests: what happens to the open ones: "cancel", or the inspector who takes them. */
  unassign: (assignmentId: string, requests?: string) => api.remove(`/admin/access/${assignmentId}`, requests ? { requests } : {}),

  /** A new sensor box on a parcel. The key is shown ONCE; only its hash is stored. */
  async createSensor(parcelId: string, name: string): Promise<{ deviceId: string; deviceKey: string }> {
    const made = await api.post<{ id: string; key: string }>("/admin/sensors", { parcel: parcelId, name: name.trim() });
    return { deviceId: made.id, deviceKey: made.key };
  },
  newSensorKey: async (deviceId: string) => (await api.post<{ key: string }>(`/admin/sensors/${deviceId}/key`)).key,
  /** Who else could take an open request. */
  otherInspectors: async (request: string) =>
    (await api.get<{ inspectors: { id: string; fullName: string; nameEn: string | null; open: number }[] }>(`/admin/requests/${request}/inspectors`)).inspectors.map(({ nameEn, fullName, ...p }) => ({ ...p, name: both(fullName, nameEn) })),
  /** The same visit for another inspector. id: the new request; null: that square was already asked from them. */
  moveRequest: (request: string, inspector: string) => api.post<{ id: string | null }>(`/admin/requests/${request}/inspector`, { inspector }),
  setSensorActive: (deviceId: string, isActive: boolean) => api.patch(`/admin/sensors/${deviceId}`, { active: isActive }),
  renameSensor: (deviceId: string, name: string, english: string) => api.patch(`/admin/sensors/${deviceId}`, { name: name.trim(), nameEn: ownEnglish(name, english) }),

  renameFarm: (farm: FarmRow, name: string, english: string) =>
    make({ kind: "farm", about: farm.name, method: "PATCH", path: `/admin/farms/${farm.id}`, body: { name: name.trim(), nameEn: ownEnglish(name, english), seen: { name: farm.nameAr } } }),
  /**
   * A parcel's name and crop (cropId null = nothing planted). Its shape comes from the KML file. Answers "now"
   * (the newest result was worked out again), "next" (it counts from the next picture) or null (the same crop).
   */
  updateParcel: async (parcel: ParcelRow, details: { name: string; english: string; cropId: number | null }): Promise<{ result: CropResult | null; how: "sent" | "queued" }> => {
    const path = `/admin/parcels/${parcel.id}`;
    const nameEn = ownEnglish(details.name, details.english);
    let how: "sent" | "queued" = "sent";
    let result: CropResult | null = null;
    // Two things, two changes: when somebody else changed only one of them, the other one is still saved.
    if (details.name.trim() !== parcel.nameAr || nameEn !== parcel.nameEn)
      how = (await make({ kind: "parcel", about: parcel.name, method: "PATCH", path, body: { name: details.name.trim(), nameEn, seen: { name: parcel.nameAr } } })).how;
    if (details.cropId !== parcel.cropId) {
      const made = await make({ kind: "crop", about: parcel.name, method: "PATCH", path, body: { crop: details.cropId, seen: { crop: parcel.cropId } } });
      how = made.how;
      result = (made.answer as { result: CropResult } | undefined)?.result ?? null;
    }
    return { result, how };
  },
  /** Everybody who can see the farm; parcels null = all of it. */
  farmPeople: async (farmId: string): Promise<{ id: string; name: string; role: Role; parcels: number | null }[]> =>
    (await api.get<{ people: { id: string; name: string; nameEn: string | null; role: Role; parcels: number | null }[] }>(`/admin/farms/${farmId}/people`)).people.map(({ nameEn, ...p }) => ({ ...p, name: both(p.name, nameEn) })),
  farmFile: (farmId: string) => api.text(`/admin/farms/${farmId}/kml`),

  /** What archiving would mean, and whether its name is used by another farm now. */
  archiveInfo: (farmId: string) => api.get<ArchiveInfo>(`/admin/farms/${farmId}/archive`),
  archiveFarm: (farmId: string) => api.post(`/admin/farms/${farmId}/archive`),
  restoreFarm: (farmId: string, name?: string) => api.post(`/admin/farms/${farmId}/restore`, name ? { name: name.trim() } : {}),
  problems: (farmId: string) => api.get<{ parcels: { id: string; why: "too_small" | "clouds" | "waiting" }[]; silent: boolean }>(`/admin/farms/${farmId}/problems`),
  /** The places in the list of the shapes that can't hold a single 10 m square. Nothing is saved. */
  checkShapes: async (parcels: KmlParcel[]): Promise<number[]> =>
    // By number: two shapes in a file may have the same name.
    (await api.post<{ tooSmall: string[] }>("/admin/farms/check", { parcels: parcels.map((p, i) => ({ name: String(i), crop_id: null, geometry: p.geometry })) }, true)).tooSmall.map(Number),

  /** What a border from a file would mean: other parcels it covers, open requests outside it. parcelId null: a new parcel. */
  checkBorder: (farmId: string, parcelId: string | null, geometry: KmlParcel["geometry"]) =>
    api.post<{ areaFeddan: number; covers: string[]; farAway: boolean; cancelled: number }>(`/admin/farms/${farmId}/border-check`, { ...(parcelId ? { parcel: parcelId } : null), geometry }),
  changeBorder: (parcelId: string, geometry: KmlParcel["geometry"]) => api.put(`/admin/parcels/${parcelId}/border`, { geometry }),
  addParcel: (farmId: string, name: string, cropId: number | null, geometry: KmlParcel["geometry"]) => api.post(`/admin/farms/${farmId}/parcels`, { name: name.trim(), crop: cropId, geometry }),

  /** After approving: the seen crop becomes the parcel's (null = nothing planted). */
  takeCrop: async (reportId: string, about: string, cropId: number | null) =>
    ((await make({ kind: "crop", about, method: "POST", path: `/admin/reports/${reportId}/crop`, body: { crop: cropId } })).answer as { result: CropResult } | undefined)?.result ?? "queued",
  cropChangeOf: async (reportId: string): Promise<CropChange | null> => {
    const { change } = await api.get<{ change: (CropChange & { madeByEn: string | null }) | null }>(`/admin/reports/${reportId}/crop`);
    return change && { ...change, madeBy: change.madeBy && both(change.madeBy, change.madeByEn) };
  },
  undoCrop: async (changeId: string, about: string) => ((await make({ kind: "cropUndo", about, method: "POST", path: `/admin/crop-changes/${changeId}/undo`, body: {} })).answer as { result: CropResult } | undefined)?.result ?? "queued",
};
