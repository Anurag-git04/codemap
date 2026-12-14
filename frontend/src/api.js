async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getConfig: () => request("/api/config"),
  saveConfig: (payload) =>
    request("/api/config", { method: "POST", body: JSON.stringify(payload) }),
  listRepos: () => request("/api/repos"),
  indexRepo: (target, refresh = false) =>
    request("/api/repos/index", {
      method: "POST",
      body: JSON.stringify({ target, refresh }),
    }),
  getGraph: (repoId) =>
    request(`/api/graph${repoId ? `?repo_id=${encodeURIComponent(repoId)}` : ""}`),
  getFile: (repoId, path) =>
    request(
      `/api/file?repo_id=${encodeURIComponent(repoId)}&path=${encodeURIComponent(path)}`
    ),
  previewRetrieval: (payload) =>
    request("/api/retrieve", { method: "POST", body: JSON.stringify(payload) }),
  ask: (payload) =>
    request("/api/ask", { method: "POST", body: JSON.stringify(payload) }),
};
