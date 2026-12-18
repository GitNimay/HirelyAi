/** Upload a cropped JPEG for a profile (avatar, cover) or a company page (logo, cover); returns its R2 key. */
export async function uploadImage(blob: Blob, kind: "profile" | "company" = "profile") {
  const res = await fetch(`/api/uploads?for=${kind}`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
  });
  const json = (await res.json()) as { key?: string; error?: string };
  if (!res.ok || !json.key) throw new Error(json.error || "Upload failed");
  return json.key;
}
