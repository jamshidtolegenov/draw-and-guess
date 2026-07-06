// In dev, Vite proxies /api/* to the Express backend (see vite.config.js).
// In production, set VITE_API_BASE to the backend's public URL if the
// frontend and backend are deployed separately (e.g. "https://api.example.com").
const API_BASE = import.meta.env.VITE_API_BASE || "";

export async function requestJson(path, init) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.ok === false) {
    throw new Error(data.error ?? "Ошибка запроса");
  }

  return data;
}
