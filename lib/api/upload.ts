import { API_ORIGIN, API_URL } from "./baseApi";

export interface UploadedFile {
  fileUrl: string;
  originalName: string;
  mimeType: string;
  size: number;
}

/** Uploads a single file to POST /uploads/:folder with the JWT token. */
export async function uploadFile(folder: string, file: File, token: string | null): Promise<UploadedFile> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`${API_URL}/uploads/${encodeURIComponent(folder)}`, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
    body: fd,
  });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  const json = (await res.json()) as { data: UploadedFile };
  return { ...json.data, fileUrl: `${API_ORIGIN}${json.data.fileUrl}` };
}

/** Uploads up to 10 files to POST /uploads/:folder/multi with the JWT token. */
export async function uploadFiles(folder: string, files: File[], token: string | null): Promise<UploadedFile[]> {
  const fd = new FormData();
  for (const f of files) fd.append("files", f);
  const res = await fetch(`${API_URL}/uploads/${encodeURIComponent(folder)}/multi`, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
    body: fd,
  });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  const json = (await res.json()) as { data: UploadedFile[] };
  return json.data.map((x) => ({ ...x, fileUrl: `${API_ORIGIN}${x.fileUrl}` }));
}
