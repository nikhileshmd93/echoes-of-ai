import { useRef, useState } from "react";
import { api, ImportCDSLResult, ImportMFCentralResult } from "../api/client";
import { useToast } from "./Toast";

interface Props {
  onImported: () => void;
  onClose: () => void;
  initialSource?: Source;
}

type Source = "cdsl" | "mfcentral";
type ImportResult = ImportCDSLResult | ImportMFCentralResult;

const SOURCES: { id: Source; label: string; hint: string; needsPassword: boolean }[] = [
  {
    id: "cdsl",
    label: "CDSL CAS",
    hint: "Demat statement — imports equity holdings only (stocks in your demat account)",
    needsPassword: true,
  },
  {
    id: "mfcentral",
    label: "MF Central",
    hint: "Statement of Account from mfcentral.com — more current NAVs, SoA MFs only",
    needsPassword: false,
  },
];

export default function IndiaImportModal({ onImported, onClose, initialSource = "cdsl" }: Props) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source>(initialSource);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentSource = SOURCES.find((s) => s.id === source)!;

  function switchSource(s: Source) {
    setSource(s);
    setFile(null);
    setError(null);
    setResult(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      let res: ImportResult;
      if (source === "cdsl") {
        res = await api.importCDSLCAS(file, password);
      } else {
        res = await api.importMFCentralCAS(file, password);
      }
      setResult(res);
      onImported();
      const count = "mf_holdings_imported" in res
        ? `${res.mf_holdings_imported} MF scheme(s)`
        : `${res.equity_holdings_imported} holding(s)`;
      toast(`Imported ${count}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md flex flex-col gap-5 p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-900 text-lg">Import India CAS</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-sm">
            Close
          </button>
        </div>

        {/* Source tabs */}
        <div className="flex gap-1 bg-gray-100 rounded-lg p-1">
          {SOURCES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => switchSource(s.id)}
              className={`flex-1 py-1.5 text-sm font-medium rounded-md transition-colors ${
                source === s.id
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-gray-500 -mt-2">{currentSource.hint}</p>

        {!result ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {/* Drop zone */}
            <div
              onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-gray-200 rounded-xl p-6 text-center cursor-pointer hover:border-indigo-400 transition-colors"
            >
              {file ? (
                <p className="text-sm text-gray-700 font-medium">{file.name}</p>
              ) : (
                <p className="text-sm text-gray-500">Click to select your {currentSource.label} PDF</p>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>

            {currentSource.needsPassword && (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  PDF Password <span className="text-gray-400">(usually your PAN number)</span>
                </label>
                <input
                  type="password"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  placeholder="e.g. ABCDE1234F"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}

            {error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>
            )}

            <button
              type="submit"
              disabled={!file || loading}
              className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {loading ? "Parsing PDF…" : "Import"}
            </button>
          </form>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-sm text-green-800">
              <p className="font-semibold mb-1">Import successful</p>
              <ul className="space-y-0.5 text-green-700">
                {"mf_holdings_imported" in result && (
                  <li>{result.mf_holdings_imported} MF scheme(s) imported</li>
                )}
                {"equity_holdings_imported" in result && (
                  <li>{result.equity_holdings_imported} equity holding(s) imported</li>
                )}
                {"navs_updated" in result && (
                  <li>{result.navs_updated} NAV(s) refreshed from AMFI</li>
                )}
                <li className="text-xs text-green-600">{result.pages_scanned} pages scanned</li>
              </ul>
            </div>
            {result.warnings.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700 space-y-1">
                {result.warnings.map((w, i) => <p key={i}>{w}</p>)}
              </div>
            )}
            <button
              onClick={onClose}
              className="px-5 py-2 bg-gray-900 text-fg text-sm font-medium rounded-lg hover:bg-gray-700 transition-colors"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
