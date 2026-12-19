import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { applicationsApi } from "./api.js";
import { Button, ButtonLink, Card, ErrorNote, Input, PageHeader, Select, Spinner } from "../../shared/ui/index.jsx";
import { useDocumentTitle } from "../../shared/lib/useDocumentTitle.js";

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "submitted", label: "Submitted" },
  { value: "under_review", label: "Under review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

const STATUS_BADGE = {
  draft: "bg-stone-100 text-stone-800",
  submitted: "bg-blue-50 text-blue-800",
  under_review: "bg-amber-50 text-amber-800",
  approved: "bg-emerald-50 text-emerald-800",
  rejected: "bg-red-50 text-red-800",
};

export default function ApplicationsPage() {
  useDocumentTitle("My Applications");
  const [items, setItems] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const res = await applicationsApi.list();
      setItems(res.items || []);
      setReminders(res.reminders || []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpdate(id, patch) {
    setError(null);
    try {
      const res = await applicationsApi.update(id, patch);
      setItems((prev) => prev.map((a) => (a._id === id ? res.application : a)));
    } catch (err) {
      setError(err);
    }
  }

  async function handleDelete(id) {
    setError(null);
    try {
      await applicationsApi.remove(id);
      setItems((prev) => prev.filter((a) => a._id !== id));
      setReminders((prev) => prev.filter((r) => r.applicationId !== id));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div>
      <PageHeader title="My Applications">
        Track the schemes you are applying for. Always submit your application on the official portal.
      </PageHeader>

      <div className="mb-4">
        <ErrorNote error={error} />
      </div>

      {reminders.length > 0 && (
        <Card className="mb-6 border-amber-300 bg-amber-50/70 p-4">
          <h2 className="text-sm font-semibold text-amber-900">Upcoming deadlines</h2>
          <ul className="mt-2 space-y-1 text-sm text-amber-900">
            {reminders.map((r) => (
              <li key={r.applicationId}>
                <Link to={`/schemes/${r.schemeSlug}`} className="font-medium underline">
                  {r.schemeName}
                </Link>
                {" — "}
                {r.overdue
                  ? `deadline passed (${new Date(r.deadline).toLocaleDateString()})`
                  : `${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"} left (${new Date(r.deadline).toLocaleDateString()})`}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {loading ? (
        <Spinner label="Loading applications" />
      ) : items.length === 0 ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-muted">You are not tracking any scheme applications yet.</p>
          <ButtonLink to="/schemes" className="mt-4">
            Browse schemes
          </ButtonLink>
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((app) => (
            <Card key={app._id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link to={`/schemes/${app.schemeSlug}`} className="text-base font-semibold text-ink hover:underline">
                    {app.schemeName}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS_BADGE[app.status] || ""}`}>
                      {app.status.replace("_", " ")}
                    </span>
                    {app.deadline && <span>Deadline: {new Date(app.deadline).toLocaleDateString()}</span>}
                    {app.submittedAt && <span>Submitted: {new Date(app.submittedAt).toLocaleDateString()}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {app.applyUrl && (
                    <Button as="a" href={app.applyUrl} target="_blank" rel="noopener noreferrer" variant="secondary">
                      Official portal ↗
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => handleDelete(app._id)}>
                    Remove
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Status</label>
                  <Select
                    options={STATUS_OPTIONS}
                    value={app.status}
                    onChange={(e) => handleUpdate(app._id, { status: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Reference / Application ID</label>
                  <Input
                    defaultValue={app.referenceNumber || ""}
                    placeholder="e.g. PMK-2026-1234"
                    onBlur={(e) => {
                      if (e.target.value !== (app.referenceNumber || "")) {
                        handleUpdate(app._id, { referenceNumber: e.target.value });
                      }
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Notes</label>
                  <Input
                    defaultValue={app.notes || ""}
                    placeholder="Pending income certificate…"
                    onBlur={(e) => {
                      if (e.target.value !== (app.notes || "")) {
                        handleUpdate(app._id, { notes: e.target.value });
                      }
                    }}
                  />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

