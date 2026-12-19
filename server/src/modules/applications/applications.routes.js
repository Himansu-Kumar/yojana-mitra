import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { APPLICATION_STATUSES } from "./applications.model.js";
import {
  listApplications,
  createApplication,
  updateApplication,
  deleteApplication,
} from "./applications.service.js";

const createSchema = z.object({
  schemeSlug: z.string().trim().min(1),
  status: z.enum(APPLICATION_STATUSES).optional(),
  referenceNumber: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const updateSchema = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  referenceNumber: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const applicationsRouter = Router();
applicationsRouter.use(requireAuth);

applicationsRouter.get("/", async (req, res) => {
  res.json(await listApplications(req.user._id));
});

applicationsRouter.post("/", validate(createSchema), async (req, res) => {
  const application = await createApplication(req.user._id, req.body);
  res.status(201).json({ application });
});

applicationsRouter.patch("/:id", validate(updateSchema), async (req, res) => {
  const application = await updateApplication(req.user._id, req.params.id, req.body);
  res.json({ application });
});

applicationsRouter.delete("/:id", async (req, res) => {
  res.json(await deleteApplication(req.user._id, req.params.id));
});

