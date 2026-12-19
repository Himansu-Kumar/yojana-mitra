import { Application } from "./applications.model.js";
import { getSchemeBySlug } from "../schemes/scheme.service.js";
import { HttpError, notFound } from "../../utils/httpError.js";

const REMINDER_WINDOW_DAYS = 14;

export async function listApplications(userId, now = new Date()) {
  const items = await Application.find({ userId }).sort({ updatedAt: -1 }).lean();
  const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_DAYS * 86400000);

  const reminders = items
    .filter(
      (a) =>
        a.deadline &&
        ["draft", "submitted", "under_review"].includes(a.status) &&
        new Date(a.deadline) <= windowEnd
    )
    .map((a) => {
      const daysLeft = Math.ceil((new Date(a.deadline).getTime() - now.getTime()) / 86400000);
      return {
        applicationId: String(a._id),
        schemeSlug: a.schemeSlug,
        schemeName: a.schemeName,
        deadline: a.deadline,
        daysLeft,
        overdue: daysLeft < 0,
      };
    });

  return { items, reminders };
}

export async function createApplication(userId, { schemeSlug, status = "draft", referenceNumber = "", notes = "" }) {
  const scheme = await getSchemeBySlug(schemeSlug);
  const existing = await Application.findOne({ userId, schemeSlug: scheme.slug }).lean();
  if (existing) throw new HttpError(409, "You are already tracking this scheme");

  const app = await Application.create({
    userId,
    schemeSlug: scheme.slug,
    schemeName: scheme.name,
    applyUrl: scheme.applyUrl || null,
    status,
    referenceNumber,
    notes,
    deadline: scheme.deadline || null,
    submittedAt: status === "submitted" ? new Date() : null,
  });
  return app.toObject();
}

export async function updateApplication(userId, id, patch) {
  const app = await Application.findOne({ _id: id, userId });
  if (!app) throw notFound("Application not found");

  if (patch.status !== undefined) {
    app.status = patch.status;
    if (patch.status === "submitted" && !app.submittedAt) {
      app.submittedAt = new Date();
    }
  }
  if (patch.referenceNumber !== undefined) app.referenceNumber = patch.referenceNumber;
  if (patch.notes !== undefined) app.notes = patch.notes;

  await app.save();
  return app.toObject();
}

export async function deleteApplication(userId, id) {
  const deleted = await Application.findOneAndDelete({ _id: id, userId }).lean();
  if (!deleted) throw notFound("Application not found");
  return { deleted: true, id: String(deleted._id) };
}
