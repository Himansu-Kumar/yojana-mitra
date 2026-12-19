import { api } from "../../shared/lib/api.js";

export const scamApi = {
  check: (text) => api("/scam/check", { method: "POST", body: { text } }),
};

