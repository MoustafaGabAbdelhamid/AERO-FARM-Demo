// Report requests and reports.
// The admin asks an inspector for a report on one 10 m square of a parcel, with a number of photos. The
// inspector goes there, the app checks he is in it, he takes the photos and says which crop
// he sees; the admin approves or rejects it (with a reason), and a rejected one is redone.
// Photos go to the private bucket inspection-photos/<inspector id>/...; every write goes through
// a database function that checks who is calling.
import { outerRing, toCrop } from "@/features/fields/fieldsRepo";
import type { Crop } from "@/features/fields/types";
import type { LatLng } from "@/lib/geo";
import { supabase } from "@/lib/supabase";

export type RequestStatus = "waiting" | "pending" | "approved" | "rejected";
export const REQUEST_STATUSES: RequestStatus[] = ["waiting", "pending", "rejected", "approved"];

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
  lat: number;
  lng: number;
  accuracyM: number;
  cropId: number | null;
  secondCropId: number | null;
  note: string;
  photoPaths: string[];
};

type RequestRow = {
  id: string;
  parcel_id: string;
  parcel_name: string;
  farm_id: string;
  farm_name: string;
  inspector_id: string;
  inspector_name: string | null;
  photos_needed: number;
  status: RequestStatus;
  requested_at: string;
  last_review_note: string | null;
  square: { type: string; coordinates: number[][][] } | null;
  pixel_x: number | null;
  pixel_y: number | null;
};

type ReportRow = {
  id: string;
  request_id: string | null;
  parcel_id: string;
  parcel_name: string;
  farm_name: string;
  inspector_name: string | null;
  photo_date: string;
  gps_accuracy_m: number;
  distance_to_parcel_m: number | null;
  lat: number;
  lng: number;
  crop_id: number | null;
  second_crop_id: number | null;
  is_mixed_parcel: boolean;
  note: string | null;
  review: "approved" | "rejected" | null;
  review_note: string | null;
  photo_paths: string[] | null;
  for_square: boolean | null;
};

const toRequest = (r: RequestRow): ReportRequest => ({
  id: r.id,
  parcelId: r.parcel_id,
  parcelName: r.parcel_name,
  farmId: r.farm_id,
  farmName: r.farm_name,
  inspectorId: r.inspector_id,
  inspectorName: r.inspector_name,
  photosNeeded: r.photos_needed,
  status: r.status,
  requestedAt: r.requested_at,
  lastReviewNote: r.last_review_note,
  square: r.square ? outerRing(r.square) : null,
  squareKey: r.pixel_x != null ? `${r.pixel_x}:${r.pixel_y}` : null,
});

const toInspection = (r: ReportRow): Inspection => ({
  id: r.id,
  requestId: r.request_id,
  parcelId: r.parcel_id,
  parcelName: r.parcel_name,
  farmName: r.farm_name,
  inspectorName: r.inspector_name,
  photoDate: r.photo_date,
  gpsAccuracyM: r.gps_accuracy_m,
  distanceM: r.distance_to_parcel_m,
  forSquare: r.for_square ?? false,
  lat: r.lat,
  lng: r.lng,
  cropId: r.crop_id,
  secondCropId: r.second_crop_id,
  isMixed: r.is_mixed_parcel,
  note: r.note,
  review: r.review,
  reviewNote: r.review_note,
  photoPaths: r.photo_paths ?? [],
});

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^,]+,/, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const randomPart = () => Math.random().toString(36).slice(2, 10);

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // the bucket's limit

/** One square the admin picked (its centre in metres, as the database names it) = one report. */
export type PickedSquare = { parcelId: string; x: number; y: number; photos: number };

/** The short code a database function raised ("too_far", "already_sent", …), if any. */
export function errorCode(e: unknown): string {
  const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  return msg.trim();
}

export const inspectionsRepo = {
  /** Requests the caller may see (the database decides): inspector = his own, admin = all. */
  async requests(opts: { inspectorId?: string } = {}): Promise<ReportRequest[]> {
    let q = supabase
      .from("report_request_list")
      .select("id, parcel_id, parcel_name, farm_id, farm_name, inspector_id, inspector_name, photos_needed, status, requested_at, last_review_note, square, pixel_x, pixel_y")
      .order("requested_at", { ascending: false })
      .limit(1000);
    if (opts.inspectorId) q = q.eq("inspector_id", opts.inspectorId);
    const { data, error } = await q;
    if (error) throw error;
    return ((data ?? []) as RequestRow[]).map(toRequest);
  },

  /** Reports the caller may see. waitingOnly: sent but not reviewed yet. */
  async list(opts: { inspectorId?: string; waitingOnly?: boolean } = {}): Promise<Inspection[]> {
    let q = supabase
      .from("inspection_list")
      .select(
        "id, request_id, parcel_id, parcel_name, farm_name, inspector_name, photo_date, gps_accuracy_m, distance_to_parcel_m, lat, lng, crop_id, second_crop_id, is_mixed_parcel, note, review, review_note, photo_paths, for_square",
      )
      .order("photo_date", { ascending: false })
      .limit(200);
    if (opts.inspectorId) q = q.eq("inspector_id", opts.inspectorId);
    if (opts.waitingOnly) q = q.is("review", null).not("request_id", "is", null);
    const { data, error } = await q;
    if (error) throw error;
    return ((data ?? []) as ReportRow[]).map(toInspection);
  },

  /** The crop list, for "which crop do you see". */
  async crops(): Promise<CropChoice[]> {
    const { data, error } = await supabase.from("crops").select("id, name_en, name_ar").order("name_en");
    if (error) throw error;
    return (data ?? []).map((c: { id: number; name_en: string; name_ar: string }) => ({
      id: c.id,
      nameEn: c.name_en,
      nameAr: c.name_ar,
      crop: toCrop(c.name_en),
    }));
  },

  /** A link to the photo that works for one hour (the bucket is private). */
  async photoUrl(path: string): Promise<string> {
    const { data, error } = await supabase.storage.from("inspection-photos").createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },

  async checkSpot(requestId: string, lat: number, lng: number, accuracyM: number): Promise<SpotCheck | null> {
    const { data, error } = await supabase.rpc("check_inspection_spot", {
      p_request: requestId,
      p_lat: lat,
      p_lng: lng,
      p_accuracy_m: accuracyM,
    });
    if (error) throw error;
    const row = (data as { distance_m: number; allowed_m: number; ok: boolean }[] | null)?.[0];
    return row ? { distanceM: row.distance_m, allowedM: row.allowed_m, ok: row.ok } : null;
  },

  /** Uploads one photo to the inspector's own folder; returns its path. */
  async uploadPhoto(userId: string, base64: string, mime: string): Promise<string> {
    const bytes = base64ToBytes(base64);
    if (bytes.length > MAX_PHOTO_BYTES) throw new Error("photo_too_big");
    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const path = `${userId}/${Date.now()}-${randomPart()}.${ext}`;
    const { error } = await supabase.storage.from("inspection-photos").upload(path, bytes, { contentType: mime, upsert: false });
    if (error) throw error;
    return path;
  },

  async submitReport(n: NewReport): Promise<string> {
    const { data, error } = await supabase.rpc("submit_report", {
      p_request: n.requestId,
      p_lat: n.lat,
      p_lng: n.lng,
      p_accuracy_m: Math.round(n.accuracyM * 10) / 10,
      p_crop: n.cropId,
      p_second_crop: n.secondCropId,
      p_note: n.note,
      p_photos: n.photoPaths,
    });
    if (error) throw error;
    return data as string;
  },

  /** Admin: approve, or reject with an optional reason the inspector sees. */
  async review(reportId: string, approve: boolean, reason?: string): Promise<void> {
    const { error } = await supabase.rpc("admin_review_report", { p_report: reportId, p_approve: approve, p_reason: reason ?? null });
    if (error) throw error;
  },

  /** Admin: ask an inspector for reports, one for each square. Returns how many were made. */
  async requestReports(inspectorId: string, squares: PickedSquare[]): Promise<number> {
    const { data, error } = await supabase.rpc("admin_request_reports", {
      p_inspector: inspectorId,
      p_squares: squares.map((s) => ({ parcel: s.parcelId, x: s.x, y: s.y, photos: s.photos })),
    });
    if (error) throw error;
    return data as number;
  },

  /** Admin: delete a request in any state, with its reports and their photo files. */
  async deleteRequest(requestId: string): Promise<void> {
    const { data, error } = await supabase.rpc("admin_delete_request", { p_request: requestId });
    if (error) throw error;
    const paths = (data as string[] | null) ?? [];
    if (paths.length > 0) await supabase.storage.from("inspection-photos").remove(paths);
  },

  /** Admin: delete an old report made before requests existed, with its photo files. */
  async deleteOldReport(report: Inspection): Promise<void> {
    const { error } = await supabase.from("inspections").delete().eq("id", report.id);
    if (error) throw error;
    if (report.photoPaths.length > 0) await supabase.storage.from("inspection-photos").remove(report.photoPaths);
  },

  /** Admin: cancel a request nothing has been sent for. */
  async cancelRequest(requestId: string): Promise<void> {
    const { error } = await supabase.rpc("admin_cancel_request", { p_request: requestId });
    if (error) throw error;
  },
};
