import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middleware/validate.js";
import { mlClient } from "../../clients/mlClient.js";

const checkSchema = z.object({
  text: z.string().trim().min(5, "Paste at least 5 characters to check").max(5000),
});

function fallbackScamCheck(text) {
  const reasons = [];
  let score = 0;
  if (/\b(pay|fee|upi|paytm|gpay|phonepe|deposit)\b/i.test(text)) {
    score += 0.4;
    reasons.push("Asks for money, a fee, or UPI payment");
  }
  if (/\b(otp|pin|cvv|password|bank account)\b/i.test(text)) {
    score += 0.4;
    reasons.push("Asks for OTP, PIN, or banking details");
  }
  if (/\.(xyz|tk|ml|ga|cf|top|click)\b|\bbit\.ly\//i.test(text)) {
    score += 0.3;
    reasons.push("Contains a shortened or unofficial link");
  }
  score = Math.min(1, Number(score.toFixed(2)));
  const label = score >= 0.5 ? "scam" : score >= 0.2 ? "suspicious" : "genuine";
  if (reasons.length === 0) reasons.push("No common payment or OTP red flags detected");
  return {
    label,
    score,
    reasons,
    advice:
      label === "genuine"
        ? "Looks safe, but always verify links end in .gov.in or .nic.in."
        : "Do not pay or share OTP/bank details. Apply only on the official .gov.in portal.",
  };
}

export const scamRouter = Router();

scamRouter.post("/check", validate(checkSchema), async (req, res) => {
  try {
    res.json(await mlClient.checkScam(req.body.text));
  } catch {
    res.json(fallbackScamCheck(req.body.text));
  }
});

