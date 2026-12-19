import { useEffect, useState } from "react";
import { documentsApi } from "./api.js";
import DocumentScanner from "./DocumentScanner.jsx";
import { Button, Card, ErrorNote, Field, Input, PageHeader, Select, Spinner } from "../../shared/ui/index.jsx";
import { useDocumentTitle } from "../../shared/lib/useDocumentTitle.js";

const DOC_TYPE_OPTIONS = [
  { value: "aadhaar", label: "Aadhaar Card" },
  { value: "pan", label: "PAN Card" },
  { value: "income_certificate", label: "Income Certificate" },
  { value: "caste_certificate", label: "Caste Certificate" },
  { value: "ration_card", label: "Ration Card" },
  { value: "bank_passbook", label: "Bank Passbook" },
  { value: "land_record", label: "Land Record (ROR / Patta)" },
  { value: "marksheet", label: "Marksheet / Student ID" },
  { value: "disability_certificate", label: "Disability Certificate (UDID)" },
  { value: "other", label: "Other Document" },
];

export default function DocumentsPage() {
  useDocumentTitle("Document Vault");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [documentType, setDocumentType] = useState("aadhaar");
  const [label, setLabel] = useState("Aadhaar Card");
  const [idLast4, setIdLast4] = useState("");

  async function load() {
    setLoading(true);
    try {
      const res = await documentsApi.list();
      setItems(res.items || []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await documentsApi.save({
        documentType,
        label: label.trim() || DOC_TYPE_OPTIONS.find((o) => o.value === documentType)?.label || "Document",
        idLast4: idLast4.trim() ? idLast4.trim().slice(-4) : null,
      });
      setItems((prev) => [res.document, ...prev]);
      setIdLast4("");
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    setError(null);
    try {
      await documentsApi.remove(id);
      setItems((prev) => prev.filter((d) => d._id !== id));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div>
      <PageHeader title="Document Vault">
        Keep track of the documents you have ready. We only store the document name and last 4 digits of any ID number.
      </PageHeader>

      <div className="mb-4">
        <ErrorNote error={error} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold">Your saved documents</h2>
            {loading ? (
              <Spinner label="Loading documents" />
            ) : items.length === 0 ? (
              <p className="mt-3 text-sm text-muted">
                No documents saved yet. Scan a document on the right or add one below.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {items.map((doc) => (
                  <li key={doc._id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <p className="font-medium text-ink">{doc.label}</p>
                      <p className="text-xs text-muted">
                        {doc.documentType.replace(/_/g, " ")}
                        {doc.idLast4 && <> · ending {doc.idLast4}</>}
                        {doc.nameOnDocument && <> · {doc.nameOnDocument}</>}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => handleDelete(doc._id)}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold">Add a document manually</h2>
            <form onSubmit={handleAdd} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Type">
                <Select
                  options={DOC_TYPE_OPTIONS}
                  value={documentType}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDocumentType(val);
                    const opt = DOC_TYPE_OPTIONS.find((o) => o.value === val);
                    if (opt) setLabel(opt.label);
                  }}
                />
              </Field>
              <Field label="Label">
                <Input value={label} onChange={(e) => setLabel(e.target.value)} required />
              </Field>
              <Field label="Last 4 digits (optional)">
                <Input
                  value={idLast4}
                  onChange={(e) => setIdLast4(e.target.value.slice(0, 4))}
                  maxLength={4}
                  placeholder="9012"
                />
              </Field>
              <div className="sm:col-span-3">
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : "Add to Vault"}
                </Button>
              </div>
            </form>
          </Card>
        </div>

        <aside>
          <DocumentScanner onSaved={(doc) => setItems((prev) => [doc, ...prev])} />
        </aside>
      </div>
    </div>
  );
}

