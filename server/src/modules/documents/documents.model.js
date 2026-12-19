import mongoose from "mongoose";

export const DOCUMENT_TYPES = [
  "aadhaar",
  "pan",
  "income_certificate",
  "caste_certificate",
  "ration_card",
  "bank_passbook",
  "land_record",
  "marksheet",
  "disability_certificate",
  "other",
];

const documentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentType: { type: String, enum: DOCUMENT_TYPES, default: "other" },
    label: { type: String, required: true, trim: true },
    nameOnDocument: { type: String, trim: true, default: null },
    // Never store full Aadhaar/PAN numbers; only last 4 characters
    idLast4: { type: String, trim: true, maxlength: 4, default: null },
    extractedFields: { type: mongoose.Schema.Types.Mixed, default: {} },
    fileName: { type: String, trim: true, default: null },
    mimeType: { type: String, trim: true, default: null },
    confidence: { type: Number, default: null },
  },
  { timestamps: true }
);

export const VaultDocument = mongoose.model("VaultDocument", documentSchema);

