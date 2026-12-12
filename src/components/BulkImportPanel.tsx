interface Props {
  bulkText: string;
  setBulkText: (v: string) => void;
  bulkPublished: boolean;
  setBulkPublished: (v: boolean) => void;
  importingBulk: boolean;
  onSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
}

export default function BulkImportPanel(props: Props) {
  const { bulkText, setBulkText, bulkPublished, setBulkPublished, importingBulk, onSubmit } = props;

  return (
            <form onSubmit={onSubmit} className="card">
              <h4 style={{ marginTop: 0 }}>Paste Rows from Spreadsheet (CSV / TSV)</h4>
              <p style={{ fontSize: "0.84rem" }}>
                One member per line: <code>chapter_code, full_name, role_title, email, institution, lead(true/false)</code>
              </p>
              <div className="field">
                <textarea
                  className="mono"
                  style={{ fontSize: "0.78rem", minHeight: "140px" }}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"in, Aarav Sharma, Chapter Lead, aarav@example.org, IISER Pune, true\nca, Maya Lin, Youth Leader, maya@example.org, UBC, false"}
                />
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", margin: "0 0.75rem 0 0" }}>
                <input
                  type="checkbox"
                  checked={bulkPublished}
                  onChange={(e) => setBulkPublished(e.target.checked)}
                />
                Published
              </label>
              <button type="submit" disabled={importingBulk || !bulkText.trim()} className="btn btn-ghost btn-sm">
                {importingBulk ? "Importing..." : "Import Pasted Rows"}
              </button>
            </form>
  );
}
