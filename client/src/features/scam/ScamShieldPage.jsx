import { useState } from "react";
import { scamApi } from "./api.js";
import { Button, Card, ErrorNote, PageHeader } from "../../shared/ui/index.jsx";
import { useDocumentTitle } from "../../shared/lib/useDocumentTitle.js";

const VERDICT_STYLE = {
  scam: "border-red-300 bg-red-50 text-red-900",
  suspicious: "border-amber-300 bg-amber-50 text-amber-900",
  genuine: "border-emerald-300 bg-emerald-50 text-emerald-900",
};

const EXAMPLES = [
  "URGENT! Pay Rs 499 registration fee via UPI and share your OTP at http://pm-yojana.xyz to get Rs 50,000 today.",
  "Check your PM-KISAN installment status only on https://pmkisan.gov.in using your Aadhaar number.",
];

export default function ScamShieldPage() {
  useDocumentTitle("Scam Shield");
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function handleCheck(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResult(await scamApi.check(text));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Scam Shield">
        Paste any WhatsApp message, SMS, or link about a government scheme to check if it looks fake.
      </PageHeader>

      <Card className="p-5">
        <form onSubmit={handleCheck} className="space-y-4">
          <textarea
            className="w-full rounded-lg border border-line bg-white p-3 text-sm text-ink placeholder:text-stone-400 focus:border-brand-600 focus:outline-none"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste the SMS or WhatsApp message here…"
            required
            minLength={5}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="submit" disabled={busy || text.trim().length < 5}>
              {busy ? "Checking…" : "Check message"}
            </Button>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setText(ex);
                    setResult(null);
                  }}
                  className="text-xs text-brand-700 hover:underline"
                >
                  Try example {i + 1}
                </button>
              ))}
            </div>
          </div>
        </form>
      </Card>

      <div className="mt-4">
        <ErrorNote error={error} />
      </div>

      {result && (
        <Card className={`mt-5 border p-5 ${VERDICT_STYLE[result.label] || ""}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold capitalize">Verdict: {result.label}</h2>
            <span className="text-xs font-semibold">Risk score: {Math.round(result.score * 100)}%</span>
          </div>
          <p className="mt-2 text-sm font-medium">{result.advice}</p>
          {result.reasons?.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {result.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

