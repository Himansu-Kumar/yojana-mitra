import { mlClient } from "../../clients/mlClient.js";
import { ELIGIBILITY_FIELDS } from "../eligibility/eligibility.fields.js";
import { VaultDocument } from "./documents.model.js";
import { getSchemeBySlug } from "../schemes/scheme.service.js";
import { notFound } from "../../utils/httpError.js";

// Fields a document is allowed to fill in on the profile
const ALLOWED_SUGGESTIONS = ["dateOfBirth", "gender", "state", "district", "annualIncome", "category"];

function clean(key, value) {
  if (value === undefined || value === null || value === "") return undefined;
  if (key === "dateOfBirth") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) || d > new Date() ? undefined : d.toISOString().slice(0, 10);
  }
  if (key === "annualIncome") {
    const n = Number(String(value).replace(/[^\d.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  const options = ELIGIBILITY_FIELDS[key]?.options;
  if (options) {
    const v = String(value).toLowerCase();
    return options.includes(v) ? v : undefined;
  }
  return String(value).trim();
}

export async function extractProfileFromDocument(file) {
  const result = await mlClient.extractDocument({
    buffer: file.buffer,
    mimetype: file.mimetype,
    filename: file.originalname,
  });

  const suggestions = {};
  for (const key of ALLOWED_SUGGESTIONS) {
    const v = clean(key, result.fields?.[key]);
    if (v !== undefined) suggestions[key] = v;
  }

  return {
    documentType: result.documentType || "unknown",
    nameOnDocument: result.fields?.name || null,
    idLast4: result.fields?.idLast4 || null,
    suggestions,
    confidence: result.confidence ?? null,
  };
}

export async function listUserDocuments(userId) {
  const items = await VaultDocument.find({ userId }).sort({ createdAt: -1 }).lean();
  return { items };
}

export async function saveUserDocument(userId, data) {
  const idLast4 = data.idLast4 ? String(data.idLast4).trim().slice(-4) : null;
  const doc = await VaultDocument.create({
    userId,
    documentType: data.documentType || "other",
    label: data.label.trim(),
    nameOnDocument: data.nameOnDocument || null,
    idLast4,
    extractedFields: data.extractedFields || {},
    fileName: data.fileName || null,
    mimeType: data.mimeType || null,
    confidence: data.confidence ?? null,
  });
  return doc.toObject();
}

export async function deleteUserDocument(userId, docId) {
  const deleted = await VaultDocument.findOneAndDelete({ _id: docId, userId }).lean();
  if (!deleted) throw notFound("Document not found");
  return { deleted: true, id: String(deleted._id) };
}

const DOC_TYPE_KEYWORDS = {
  aadhaar: ["aadhaar", "aadhar", "uidai"],
  pan: ["pan"],
  income_certificate: ["income"],
  caste_certificate: ["caste", "category", "sc/st", "obc", "ews"],
  ration_card: ["ration", "bpl"],
  bank_passbook: ["bank", "passbook", "account"],
  land_record: ["land", "khasra", "khatauni", "patta", "ror"],
  marksheet: ["marksheet", "mark sheet", "school", "college", "bonafide", "student", "education"],
  disability_certificate: ["disability", "udid", "divyang"],
};

function matchesRequirement(reqName, vaultDoc) {
  const needle = reqName.toLowerCase();
  const label = (vaultDoc.label || "").toLowerCase();
  if (label && (needle.includes(label) || label.includes(needle))) return true;
  const keywords = DOC_TYPE_KEYWORDS[vaultDoc.documentType] || [];
  return keywords.some((kw) => needle.includes(kw));
}

export async function getSchemeDocumentChecklist(userId, slug) {
  const scheme = await getSchemeBySlug(slug);
  const vaultDocs = await VaultDocument.find({ userId }).lean();
  const items = (scheme.documents || []).map((name) => {
    const match = vaultDocs.find((d) => matchesRequirement(name, d));
    return {
      name,
      present: Boolean(match),
      ...(match
        ? {
            matchedDocument: {
              id: String(match._id),
              label: match.label,
              documentType: match.documentType,
              idLast4: match.idLast4,
            },
          }
        : {}),
    };
  });
  return { schemeSlug: scheme.slug, items };
}
