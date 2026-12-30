// The fixed lists of the backend.
import { api } from "./api";

export type NamedRow = { id: number; nameEn: string; nameAr: string };
export const lists = () => api.get<{ crops: NamedRow[]; governorates: NamedRow[] }>("/lists");
