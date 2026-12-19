import { api } from "../../shared/lib/api.js";

export const applicationsApi = {
  list: () => api("/applications"),
  create: (data) => api("/applications", { method: "POST", body: data }),
  update: (id, data) => api(`/applications/${encodeURIComponent(id)}`, { method: "PATCH", body: data }),
  remove: (id) => api(`/applications/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

