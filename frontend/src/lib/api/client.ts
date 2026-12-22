export async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const opts: RequestInit = { ...init };
  if (init?.json !== undefined) {
    opts.body = JSON.stringify(init.json);
    opts.headers = { "Content-Type": "application/json", ...init.headers };
  }
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const err = await res.json();
      msg = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
    } catch {
      // ignore
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("json")) return res.json() as Promise<T>;
  return (await res.blob()) as unknown as T;
}

export const materialFileUrl = (kind: string, path: string) =>
  `/api/materials/file/${kind}/${encodeURIComponent(path)}`;

export const materialThumbUrl = (kind: string, path: string) =>
  `/api/materials/thumb/${kind}/${encodeURIComponent(path)}`;
