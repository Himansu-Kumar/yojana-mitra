import { Scheme } from "./scheme.model.js";
import { notFound, badRequest } from "../../utils/httpError.js";
import { mlClient } from "../../clients/mlClient.js";
import { validateRules } from "../eligibility/eligibility.rules.js";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length && i < b.length; i++) dot += a[i] * b[i];
  return dot;
}

function schemeToSearchText(s) {
  return [
    s.name,
    s.ministry,
    s.state && s.state !== "all" ? s.state : "",
    ...(s.categories || []),
    ...(s.lifeEvents || []),
    s.description,
    s.eligibilityText,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Lists schemes with semantic search (when ML is up) or text search fallback, and filters (active only). */
export async function listSchemes({ q, category, lifeEvent, page = 1, limit = 50 } = {}) {
  const filter = { isActive: { $ne: false } };
  if (category) filter.categories = category;
  if (lifeEvent) filter.lifeEvents = lifeEvent;

  let items;
  let searchMode;
  if (q) {
    const candidates = await Scheme.find(filter).lean();
    try {
      if (candidates.length > 0) {
        const texts = [q, ...candidates.map(schemeToSearchText)];
        const { vectors } = await mlClient.embedTexts(texts);
        const queryVec = vectors[0];
        const rx = new RegExp(escapeRegex(q), "i");
        const scored = candidates
          .map((scheme, idx) => {
            const sim = cosineSimilarity(queryVec, vectors[idx + 1] || []);
            const lexicalBoost = rx.test(scheme.name) ? 0.25 : rx.test(schemeToSearchText(scheme)) ? 0.1 : 0;
            return { scheme, score: sim + lexicalBoost };
          })
          .filter((x) => x.score > 0.08)
          .sort((a, b) => b.score - a.score);
        items = scored.map((x) => x.scheme);
        searchMode = "semantic";
      } else {
        items = [];
        searchMode = "semantic";
      }
    } catch {
      // Fallback when ML service is unavailable
      items = await Scheme.find({ ...filter, $text: { $search: q } }, { score: { $meta: "textScore" } })
        .sort({ score: { $meta: "textScore" } })
        .lean();
      if (items.length === 0) {
        const rx = new RegExp(escapeRegex(q), "i");
        items = await Scheme.find({ ...filter, $or: [{ name: rx }, { description: rx }, { categories: rx }] }).lean();
      }
      searchMode = "text";
    }
  } else {
    items = await Scheme.find(filter).sort({ name: 1 }).lean();
  }

  const total = items.length;
  const start = (page - 1) * limit;
  return { items: items.slice(start, start + limit), total, page, limit, ...(searchMode ? { searchMode } : {}) };
}

export async function getSchemeBySlug(slug) {
  const scheme = await Scheme.findOne({ slug }).lean();
  if (!scheme) throw notFound("Scheme not found");
  return scheme;
}

/** All schemes whose rules are approved and active (used by the eligibility engine). */
export function getApprovedSchemes() {
  return Scheme.find({ rulesStatus: "approved", isActive: { $ne: false } }).lean();
}

/** Admin: creates a new scheme */
export async function createScheme(data) {
  const scheme = new Scheme(data);
  await scheme.save();
  return scheme.toObject();
}

/** Admin: updates an existing scheme by slug */
export async function updateScheme(slug, patch) {
  const scheme = await Scheme.findOneAndUpdate({ slug }, { $set: patch }, { new: true, runValidators: true });
  if (!scheme) throw notFound("Scheme not found");
  return scheme.toObject();
}

/** Admin: soft deletes a scheme by setting isActive = false */
export async function deactivateScheme(slug) {
  const scheme = await Scheme.findOneAndUpdate({ slug }, { $set: { isActive: false } }, { new: true });
  if (!scheme) throw notFound("Scheme not found");
  return scheme.toObject();
}

/** Admin: lists all schemes including inactive and drafts */
export async function listAllSchemesForAdmin({ q, status } = {}) {
  const filter = {};
  if (status === "active") filter.isActive = { $ne: false };
  else if (status === "inactive") filter.isActive = false;
  else if (status === "draft" || status === "approved") filter.rulesStatus = status;

  let items;
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    items = await Scheme.find({
      ...filter,
      $or: [{ name: rx }, { slug: rx }, { ministry: rx }, { description: rx }],
    })
      .sort({ updatedAt: -1, name: 1 })
      .lean();
  } else {
    items = await Scheme.find(filter).sort({ updatedAt: -1, name: 1 }).lean();
  }
  return { items };
}

/** Admin: asks ML service to draft rules from eligibilityText without saving */
export async function draftRulesFromText(eligibilityText) {
  if (!eligibilityText || !eligibilityText.trim()) {
    throw badRequest("Eligibility text is required to draft rules");
  }
  const { rules = [] } = await mlClient.extractRules(eligibilityText.trim());
  const check = validateRules(rules);
  if (!check.ok) {
    throw badRequest("Extracted rules failed validation", check.errors);
  }
  return { rules, rulesStatus: "draft" };
}

/** Admin: asks ML service to draft rules for an existing scheme and saves as draft */
export async function draftSchemeRules(slug, eligibilityTextOverride) {
  const scheme = await Scheme.findOne({ slug });
  if (!scheme) throw notFound("Scheme not found");

  const text = (eligibilityTextOverride ?? scheme.eligibilityText ?? "").trim();
  if (!text) {
    throw badRequest("Eligibility text is required to draft rules");
  }

  const { rules } = await draftRulesFromText(text);
  scheme.eligibilityText = text;
  scheme.rules = rules;
  scheme.rulesStatus = "draft";
  await scheme.save();
  return { scheme: scheme.toObject(), rules, rulesStatus: "draft" };
}

/** Admin: approves drafted rules (optionally updating rules at the same time) */
export async function approveSchemeRules(slug, rulesOverride) {
  const scheme = await Scheme.findOne({ slug });
  if (!scheme) throw notFound("Scheme not found");

  if (rulesOverride !== undefined) {
    const check = validateRules(rulesOverride);
    if (!check.ok) {
      throw badRequest("Invalid rules", check.errors);
    }
    scheme.rules = rulesOverride;
  }

  scheme.rulesStatus = "approved";
  await scheme.save();
  return { scheme: scheme.toObject(), rulesStatus: "approved" };
}
