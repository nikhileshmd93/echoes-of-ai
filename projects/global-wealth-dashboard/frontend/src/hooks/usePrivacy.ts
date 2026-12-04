import { useEffect, useState } from "react";

const KEY = "ow_privacy";

function initial(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function usePrivacy(): [boolean, () => void] {
  const [on, setOn] = useState<boolean>(initial);
  useEffect(() => {
    document.documentElement.classList.toggle("privacy", on);
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* ignore */ }
  }, [on]);
  return [on, () => setOn((v) => !v)];
}
