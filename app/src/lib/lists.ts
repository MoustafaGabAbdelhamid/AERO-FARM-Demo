// The fixed lists of the backend: crops, governorates, and the admin's English spellings of names.
import { api } from "./api";

export type NamedRow = { id: number; nameEn: string; nameAr: string };
export const lists = () => api.get<{ crops: NamedRow[]; governorates: NamedRow[]; names: { ar: string; en: string }[] }>("/lists");
