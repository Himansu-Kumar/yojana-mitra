import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { badRequest, forbidden } from "../../utils/httpError.js";
import { DOCUMENT_TYPES } from "./documents.model.js";
import {
  extractProfileFromDocument,
  listUserDocuments,
  saveUserDocument,
  deleteUserDocument,
  getSchemeDocumentChecklist,
} from "./documents.service.js";

const ALLOWED = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

// Kept in memory only: nothing is written to disk in the prototype.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    ALLOWED.includes(file.mimetype) ? cb(null, true) : cb(badRequest("Upload a JPG, PNG, WEBP or PDF file")),
});

export const documentsRouter = Router();

// Reads a document and returns suggested profile values. Does NOT save anything:
// the user reviews the suggestions and saves them through PUT /api/profile.
documentsRouter.post("/extract", requireAuth, upload.single("file"), async (req, res) => {
  if (!req.user.consent?.documentsAt) {
    throw forbidden("Please agree to document processing first");
  }
  if (!req.file) throw badRequest("Attach a file in the 'file' field");
  res.json(await extractProfileFromDocument(req.file));
});

const saveDocSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES).default("other"),
  label: z.string().trim().min(1, "Label is required").max(120),
  nameOnDocument: z.string().trim().max(120).nullable().optional(),
  idLast4: z
    .string()
    .trim()
    .max(4, "Only the last 4 characters of an ID number may be stored")
    .nullable()
    .optional(),
  extractedFields: z.record(z.string(), z.any()).optional(),
  fileName: z.string().trim().max(200).nullable().optional(),
  mimeType: z.string().trim().max(100).nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
});

documentsRouter.get("/", requireAuth, async (req, res) => {
  res.json(await listUserDocuments(req.user._id));
});

documentsRouter.post("/", requireAuth, validate(saveDocSchema), async (req, res) => {
  const document = await saveUserDocument(req.user._id, req.body);
  res.status(201).json({ document });
});

documentsRouter.delete("/:id", requireAuth, async (req, res) => {
  res.json(await deleteUserDocument(req.user._id, req.params.id));
});

documentsRouter.get("/checklist/:slug", requireAuth, async (req, res) => {
  res.json(await getSchemeDocumentChecklist(req.user._id, req.params.slug));
});
