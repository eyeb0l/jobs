"use client";

import { useEffect } from "react";

function confirmUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function guardNavigation(event: MouseEvent | SubmitEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return;
  if (event instanceof MouseEvent) {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    if (link.pathname.startsWith("/api/") || (link.origin === location.origin && link.pathname === location.pathname && link.search === location.search)) return;
  } else if (!event.target.matches("form[data-leave]")) return;

  if (!window.confirm("Discard your unsaved changes and leave this page?")) {
    event.preventDefault();
    event.stopPropagation();
  }
}

// One prompt even if more than one editor is dirty. Keep drafts in memory only.
let editors = 0;
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    if (++editors === 1) {
      window.addEventListener("beforeunload", confirmUnload);
      document.addEventListener("click", guardNavigation, true);
      document.addEventListener("submit", guardNavigation, true);
    }
    return () => {
      if (--editors === 0) {
        window.removeEventListener("beforeunload", confirmUnload);
        document.removeEventListener("click", guardNavigation, true);
        document.removeEventListener("submit", guardNavigation, true);
      }
    };
  }, [dirty]);
}
