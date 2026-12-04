import { useRef, useState } from "react";
import { api, ImportPositionsResult } from "../api/client";

interface Props {
  onImported: () => void;
  onClose: () => void;
}

export default function USImportModal({ onImported, onClose }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportPositionsResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.importPositions(file);
      setResult(res);
      onImported();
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
          <h2 className="font-semibold text-gray-900 text-lg">Import US Positions</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-sm">
            Close
          </button>
        </div>

        <p className="text-xs text-gray-500">
          Download from Fidelity → <span className="font-medium">Accounts &amp; Trade → Portfolio → Download</span>.
          Includes all Fidelity accounts and linked Robinhood holdings.
        </p>

        {!result ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div
              onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-gray-200 rounded-xl p-6 text-center cursor-pointer hover:border-indigo-400 transition-colors"
            >
              {file ? (
                <p className="text-sm text-gray-700 font-medium">{file.name}</p>
              ) : (
                <p className="text-sm text-gray-500">
                  Click to select <span className="font-medium">Portfolio_Positions_*.csv</span>
                </p>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>

            {error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>
            )}

            <button
              type="submit"
              disabled={!file || loading}
              className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {loading ? "Importing…" : "Import"}
            </button>
          </form>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-sm text-green-800">
              <p className="font-semibold mb-1">Import successful</p>
              <ul className="space-y-0.5 text-green-700">
                <li>{result.holdings_imported} holding(s) imported</li>
                <li>{result.prices_seeded} price(s) seeded from CSV</li>
                <li className="capitalize">{result.brokerages.join(", ")} account(s) replaced</li>
                <li className="text-xs text-green-600">{result.rows_skipped} rows skipped</li>
                <li className="font-semibold mt-1">
                  CSV total: {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(result.total_value_csv)}
                </li>
              </ul>
            </div>
            {result.skipped_details.length > 0 && (
              <details className="text-xs text-gray-500">
                <summary className="cursor-pointer select-none text-gray-400 hover:text-gray-600">
                  {result.rows_skipped} skipped rows — click to expand
                </summary>
                <ul className="mt-2 space-y-0.5 font-mono bg-gray-50 rounded-lg p-3 max-h-48 overflow-y-auto">
                  {result.skipped_details.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              </details>
            )}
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
