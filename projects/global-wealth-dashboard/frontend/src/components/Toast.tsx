import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ToastType = "success" | "error" | "info";

interface ToastData { id: number; message: string; type: ToastType; }
interface ToastCtx { toast: (message: string, type?: ToastType) => void; }

const Ctx = createContext<ToastCtx>({ toast: () => {} });
export function useToast() { return useContext(Ctx); }

let _id = 0;
const DURATION = 3200;

const ICONS: Record<ToastType, string> = { success: "✓", error: "✕", info: "i" };
const ICON_BG: Record<ToastType, string> = {
  success: "bg-emerald-500",
  error:   "bg-red-500",
  info:    "bg-blue-500",
};

function ToastItem({ data, onRemove }: { data: ToastData; onRemove: () => void }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(onRemove, 280);
    }, DURATION);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, []);

  function dismiss() { setVisible(false); setTimeout(onRemove, 280); }

  return (
    <div
      onClick={dismiss}
      className={`flex items-start gap-3 bg-gray-900 dark:bg-gray-800 border border-fg/10 rounded-xl px-4 py-3 shadow-2xl cursor-pointer select-none transition-all duration-300 ease-out min-w-[240px] max-w-[340px] ${
        visible ? "opacity-100 translate-y-0 scale-100" : "opacity-0 translate-y-3 scale-95"
      }`}
    >
      <span className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-fg text-[11px] font-bold mt-0.5 ${ICON_BG[data.type]}`}>
        {ICONS[data.type]}
      </span>
      <p className="text-sm text-gray-100 leading-snug flex-1">{data.message}</p>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastData[]>([]);

  const toast = useCallback((message: string, type: ToastType = "success") => {
    setToasts((prev) => [...prev, { id: ++_id, message, type }]);
  }, []);

  const remove = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <Ctx.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto">
            <ToastItem data={t} onRemove={() => remove(t.id)} />
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
