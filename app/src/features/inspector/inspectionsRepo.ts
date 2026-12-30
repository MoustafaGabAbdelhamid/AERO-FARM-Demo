// Report requests and reports.
// The admin asks an inspector for a report on one 10 m square of a parcel, with a number of photos. The
// inspector goes there, the app checks he is in it, he takes the photos and says which crop
// he sees; the admin approves or rejects it (with a reason), and a rejected one is redone.
// Photos are private: the backend checks who is asking before it sends one.
import { outerRing, toCrop } from "@/features/fields/fieldsRepo";
import type { Crop } from "@/features/fields/types";
import { api } from "@/lib/api";
import type { LatLng } from "@/lib/geo";
import { lists } from "@/lib/lists";
import { both } from "@/lib/names";

export type RequestStatus = "waiting" | "pending" | "approved" | "rejected" | "cancelled";
export const REQUEST_STATUSES: RequestStatus[] = ["waiting", "pending", "rejected", "approved", "cancelled"];

export type ReportRequest = {
  id: string;
  parcelId: string;
  parcelName: string;
  farmId: string;
  farmName: string;
  inspectorId: string;
  inspectorName: string | null;
  photosNeeded: number;
  status: RequestStatus;
  requestedAt: string;
  lastReviewNote: string | null; // why the latest report was rejected
  square: LatLng[] | null; // the 10 m square to report on; null = the whole parcel (old requests)
  squareKey: string | null; // its name, the same as FieldSquare.key
};

export type Inspection = {
  id: string;
  requestId: string | null;
  parcelId: string;
  parcelName: string;
  farmName: string;
  inspectorName: string | null;
  photoDate: string;
  receivedAt: string; // later than photoDate when there was no signal
  reviewedAt: string | null;
  gpsAccuracyM: number;
  distanceM: number | null; // from the asked square, or from the parcel
  forSquare: boolean;
  lat: number;
  lng: number;
  cropId: number | null; // null = nothing planted
  secondCropId: number | null;
  isMixed: boolean;
  note: string | null;
  review: "approved" | "rejected" | null;
  reviewNote: string | null;
  photoPaths: string[];
};

export type CropChoice = { id: number; crop: Crop; nameEn: string; nameAr: string };

export type SpotCheck = { distanceM: number; allowedM: number; ok: boolean };

export type NewReport = {
  requestId: string;
  number: string; // the same for every try, so that a report sent twice counts once
  lat: number;
  lng: number;
  accuracyM: number;
  cropId: number | null;
  secondCropId: number | null;
  note: string;
  photoPaths: string[];
};

type English = { parcelNameEn: string | null; farmNameEn: string | null; inspectorNameEn: string | null };
/** The names with their own English. */
const named = <T extends { parcelName: string; farmName: string; inspectorName: string | null }>({ parcelNameEn, farmNameEn, inspectorNameEn, ...r }: T & English) => ({
  ...r,
  parcelName: both(r.parcelName, parcelNameEn),
  farmName: both(r.farmName, farmNameEn),
  inspectorName: r.inspectorName && both(r.inspectorName, inspectorNameEn),
});

type RequestAnswer = Omit<ReportRequest, "square" | "squareKey"> & English & { square: { type: string; coordinates: number[][][] } | null; x: number | null; y: number | null };
const toRequest = ({ square, x, y, ...r }: RequestAnswer): ReportRequest => ({ ...named(r), square: square ? outerRing(square) : null, squareKey: x != null ? `${x}:${y}` : null });

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^,]+,/, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // the backend's limit

/** One square the admin picked (its centre in metres, as the database names it) = one report. */
export type PickedSquare = { parcelId: string; x: number; y: number; photos: number };

/** What the backend answered, in one word ("too_far", "already_sent", …). */
export const errorCode = (e: unknown): string => (e instanceof Error ? e.message : String(e)).trim();

export const inspectionsRepo = {
  /** Requests the caller may see: an inspector gets their own, the admin all. */
  requests: async (opts: { inspectorId?: string } = {}): Promise<ReportRequest[]> =>
    (await api.get<{ requests: RequestAnswer[] }>(`/requests${opts.inspectorId ? `?inspector=${opts.inspectorId}` : ""}`)).requests.map(toRequest),

  /** Every report the caller may see. waitingOnly: sent but not reviewed yet. */
  async list(opts: { waitingOnly?: boolean } = {}): Promise<Inspection[]> {
    const reports = (await api.get<{ reports: (Inspection & English)[] }>("/reports")).reports.map((r) => named(r) as Inspection);
    return opts.waitingOnly ? reports.filter((r) => !r.review && r.requestId) : reports;
  },

  /** The crop list, for "which crop do you see". */
  crops: async (): Promise<CropChoice[]> => (await lists()).crops.map((c) => ({ ...c, crop: toCrop(c.nameEn) })),

  /** A private photo, for <Image>. */
  photo: (path: string) => api.file(`/photos/${path}`),

  /** The parcel's owners and their numbers, while the request is open. */
  owners: async (requestId: string): Promise<{ name: string; phone: string | null }[]> =>
    (await api.get<{ owners: { name: string; nameEn: string | null; phone: string | null }[] }>(`/requests/${requestId}/owners`)).owners.map((o) => ({ name: both(o.name, o.nameEn), phone: o.phone })),

  async checkSpot(requestId: string, lat: number, lng: number, accuracyM: number): Promise<SpotCheck | null> {
    const { place } = await api.post<{ place: { distance: number; allowed: number; ok: boolean } | null }>(`/requests/${requestId}/place`, { lat, lng, accuracy: accuracyM });
    return place && { distanceM: place.distance, allowedM: place.allowed, ok: place.ok };
  },

  /** Uploads one photo of a request; answers its path. Sent again with the same number, it is the same photo. */
  async uploadPhoto(requestId: string, number: string, base64: string): Promise<string> {
    const bytes = base64ToBytes(base64);
    if (bytes.length > MAX_PHOTO_BYTES) throw new Error("photo_too_big");
    return (await api.upload<{ path: string }>(`/requests/${requestId}/photos/${number}`, bytes)).path;
  },

  submitReport: async (n: NewReport): Promise<string> =>
    (
      await api.post<{ id: string }>(`/requests/${n.requestId}/report`, {
        number: n.number,
        lat: n.lat,
        lng: n.lng,
        accuracy: Math.round(n.accuracyM * 10) / 10,
        crop: n.cropId,
        secondCrop: n.secondCropId,
        note: n.note,
        photos: n.photoPaths,
      })
    ).id,

  /** Admin: approve, or reject with an optional reason the inspector sees. */
  review: (reportId: string, approve: boolean, reason?: string) => api.post(`/admin/reports/${reportId}/review`, { approve, reason: reason ?? null }),

  /** Admin: ask an inspector for reports, one for each square. Returns how many were made. */
  requestReports: async (inspectorId: string, squares: PickedSquare[]): Promise<number> =>
    (await api.post<{ made: number }>("/admin/requests", { inspector: inspectorId, squares: squares.map((s) => ({ parcel: s.parcelId, x: s.x, y: s.y, photos: s.photos })) })).made,

  /** Admin: the number of photos, while nothing has been sent. */
  setPhotos: (requestId: string, photos: number) => api.patch(`/admin/requests/${requestId}`, { photos }),

  /** Admin: cancel an open request. It stays in the lists as cancelled. */
  cancelRequest: (requestId: string) => api.post(`/admin/requests/${requestId}/cancel`),
};
