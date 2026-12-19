import mongoose from "mongoose";

export const APPLICATION_STATUSES = ["draft", "submitted", "under_review", "approved", "rejected"];

const applicationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    schemeSlug: { type: String, required: true, lowercase: true, trim: true },
    schemeName: { type: String, required: true, trim: true },
    applyUrl: { type: String, default: null },
    status: { type: String, enum: APPLICATION_STATUSES, default: "draft" },
    referenceNumber: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },
    deadline: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

applicationSchema.index({ userId: 1, schemeSlug: 1 }, { unique: true });

export const Application = mongoose.model("Application", applicationSchema);

