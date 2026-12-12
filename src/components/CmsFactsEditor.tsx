import type { CmsFact } from "../lib/cms";

interface Props {
  facts: CmsFact[];
  setFacts: React.Dispatch<React.SetStateAction<CmsFact[]>>;
  labelPlaceholder?: string;
}

/** Shared key/value facts editor used by both outreach and past-event forms. */
export default function CmsFactsEditor({ facts, setFacts, labelPlaceholder = "Label" }: Props) {
  return (
    <div style={{ marginBottom: "0.85rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
        <strong style={{ fontSize: "0.85rem" }}>Key Facts ({facts.length})</strong>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setFacts((prev) => [...prev, { label: "", value: "" }])}
        >
          + Add Fact
        </button>
      </div>
      {facts.map((f, idx) => (
        <div key={idx} className="cms-kv-row">
          <input
            placeholder={labelPlaceholder}
            value={f.label}
            onChange={(e) =>
              setFacts((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
            }
          />
          <input
            placeholder="Value"
            value={f.value}
            onChange={(e) =>
              setFacts((prev) => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))
            }
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setFacts((prev) => prev.filter((_, i) => i !== idx))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
