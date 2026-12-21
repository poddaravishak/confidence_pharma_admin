import { API_ORIGIN, API_URL } from "./baseApi";
import { loadSavedSession } from "@/lib/redux/authSlice";

export interface UploadedFile {
  /** Absolute URL: a Cloudinary https URL, or the API's /uploads path in local mode. */
  fileUrl: string;
  publicId?: string;
  originalName: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
}

/** Cloudinary returns absolute URLs; local-disk mode returns /uploads/... paths. */
const absolute = (url: string) => (/^https?:\/\//i.test(url) ? url : `${API_ORIGIN}${url}`);

/** Uses the given token, or the signed-in session's token. */
const authHeaders = (token?: string | null): HeadersInit | undefined => {
  const t = token ?? loadSavedSession()?.accessToken ?? null;
  return t ? { authorization: `Bearer ${t}` } : undefined;
};

async function errorFrom(res: Response): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: { message?: string }; message?: string };
    const msg = body.error?.message ?? body.message;
    if (msg) return new Error(msg);
  } catch {
    /* not JSON */
  }
  return new Error(`Upload failed (${res.status})`);
}

/** Uploads a single file to POST /uploads/:folder (stored on Cloudinary). */
export async function uploadFile(folder: string, file: File, token?: string | null): Promise<UploadedFile> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`${API_URL}/uploads/${encodeURIComponent(folder)}`, {
    method: "POST",
    headers: authHeaders(token),
    body: fd,
  });
  if (!res.ok) throw await errorFrom(res);
  const json = (await res.json()) as { data: UploadedFile };
  return { ...json.data, fileUrl: absolute(json.data.fileUrl) };
}

/** Uploads up to 10 files to POST /uploads/:folder/multi (stored on Cloudinary). */
export async function uploadFiles(folder: string, files: File[], token?: string | null): Promise<UploadedFile[]> {
  if (!files.length) return [];
  const fd = new FormData();
  for (const f of files) fd.append("files", f);
  const res = await fetch(`${API_URL}/uploads/${encodeURIComponent(folder)}/multi`, {
    method: "POST",
    headers: authHeaders(token),
    body: fd,
  });
  if (!res.ok) throw await errorFrom(res);
  const json = (await res.json()) as { data: UploadedFile[] };
  return json.data.map((x) => ({ ...x, fileUrl: absolute(x.fileUrl) }));
}
