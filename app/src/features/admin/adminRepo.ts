// Everything the admin screens read and change. The backend lets only an active admin do these things, and
// the access rules in the database check it again.
import type { Role } from "@/features/auth/authStore";
import { api } from "@/lib/api";
import { lists, type NamedRow } from "@/lib/lists";
import { both, guessEnglish } from "@/lib/names";
import type { KmlParcel } from "./kml";

export type { NamedRow };
// name: with its English, for showing. nameAr: as it was typed, for changing. nameEn: null = the app writes it itself.
type Names = { name: string; nameAr: string; nameEn: string | null };
export type FarmRow = Names & { id: string; archivedAt: string | null; governorate: string; governorateAr: string; parcelCount: number; areaFeddan: number };
export type ParcelRow = Names & { id: string; farmId: string; cropEn: string | null; cropId: number | null; areaFeddan: number };
export type Person = { id: string; fullName: string; nameAr: string; nameEn: string | null; username: string; role: Role; phone: string | null; isActive: boolean; createdAt: string };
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
export const jobActive = (job: PictureJob | null | undefined) => job?.state === "waiting" || job?.state === "reading";


/** The admin's English for a name, or null when it is the same as the app's own. */
const ownEnglish = (arabic: string, english: string) => (english.trim() && english.trim() !== guessEnglish(arabic) ? english.trim() : null);

export const adminRepo = {
  governorates: async (): Promise<NamedRow[]> => (await lists()).governorates,
  crops: async (): Promise<NamedRow[]> => (await lists()).crops,
  parcels: async (): Promise<ParcelRow[]> => (await api.get<{ parcels: Omit<ParcelRow, "nameAr">[] }>("/admin/parcels")).parcels.map((p) => ({ ...p, nameAr: p.name, name: both(p.name, p.nameEn) })),

  async farms(): Promise<FarmRow[]> {
    const { farms } = await api.get<{ farms: { id: string; name: string; nameEn: string | null; archivedAt: string | null; governorateEn: string | null; governorateAr: string | null; parcels: number; areaFeddan: number }[] }>("/farms");
    return farms.map((f) => ({ id: f.id, name: both(f.name, f.nameEn), nameAr: f.name, nameEn: f.nameEn, archivedAt: f.archivedAt, governorate: f.governorateEn ?? "", governorateAr: f.governorateAr ?? "", parcelCount: f.parcels, areaFeddan: f.areaFeddan }));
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

  /** Removes a person and their login. Refused ("has_history") for someone who sent reports. */
  deletePerson: (profileId: string) => api.remove(`/admin/people/${profileId}`),

  assignments: async (profileId: string): Promise<Assignment[]> =>
    (await api.get<{ access: { id: string; farm: string; parcel: string | null }[] }>(`/access?person=${profileId}`)).access.map((a) => ({ id: a.id, farmId: a.farm, parcelId: a.parcel })),
  /** Gives several parcels of one farm at once; parcelIds null = the whole farm (never to a farm owner). */
  assignMany: (profileId: string, farmId: string, parcelIds: string[] | null) => api.post(`/admin/people/${profileId}/access`, { farm: farmId, parcels: parcelIds }),
  unassign: (assignmentId: string) => api.remove(`/admin/access/${assignmentId}`),

  /** A new sensor box on a parcel. The key is shown ONCE; only its hash is stored. */
  async createSensor(parcelId: string, name: string): Promise<{ deviceId: string; deviceKey: string }> {
    const made = await api.post<{ id: string; key: string }>("/admin/sensors", { parcel: parcelId, name: name.trim() });
    return { deviceId: made.id, deviceKey: made.key };
  },
  newSensorKey: async (deviceId: string) => (await api.post<{ key: string }>(`/admin/sensors/${deviceId}/key`)).key,
  setSensorActive: (deviceId: string, isActive: boolean) => api.patch(`/admin/sensors/${deviceId}`, { active: isActive }),
  renameSensor: (deviceId: string, name: string, english: string) => api.patch(`/admin/sensors/${deviceId}`, { name: name.trim(), nameEn: ownEnglish(name, english) }),
  /** Removes a sensor box and everything it sent. */
  deleteSensor: (deviceId: string) => api.remove(`/admin/sensors/${deviceId}`),

  renameFarm: (farmId: string, name: string, english: string) => api.patch(`/admin/farms/${farmId}`, { name: name.trim(), nameEn: ownEnglish(name, english) }),
  /** A parcel's name and crop (cropId null = nothing planted). Its shape comes from the KML file. */
  updateParcel: (parcelId: string, details: { name: string; english: string; cropId: number | null }) =>
    api.patch(`/admin/parcels/${parcelId}`, { name: details.name.trim(), nameEn: ownEnglish(details.name, details.english), crop: details.cropId }),
  /** Deletes a farm with everything on it, its file and its photos. */
  deleteFarm: (farmId: string) => api.remove(`/admin/farms/${farmId}`, {}, true),
};
