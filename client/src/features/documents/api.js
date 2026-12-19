import { api } from "../../shared/lib/api.js";

export const documentsApi = {
  extract: (file) => {
    const form = new FormData();
    form.append("file", file);
    return api("/documents/extract", { method: "POST", form });
  },
  list: () => api("/documents"),
  save: (data) => api("/documents", { method: "POST", body: data }),
  remove: (id) => api(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  checklist: (slug) => api(`/documents/checklist/${encodeURIComponent(slug)}`),
};
