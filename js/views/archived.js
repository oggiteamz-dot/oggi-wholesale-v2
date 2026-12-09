// The page an archived route shows instead of its screen (see js/lib/archived.js).
// Registered AFTER every role's routes, so it replaces those handlers (router.register replaces by pattern)
// without deleting a line of them.
import { ARCHIVED_PATHS } from "../lib/archived.js";
import { emptyState } from "../components/empty-state.js";

function archivedView(outlet) {
  const box = emptyState({
    icon: "🏬",
    title: "This part of the app is resting for now",
    body: "Browsing other wholesalers is switched off for the moment. Your own suppliers' stores, your cart and your orders all work as usual.",
  });
  const go = document.createElement("a");
  go.href = "#/buyer";
  go.className = "btn btn-primary";
  go.textContent = "Go to my store";
  go.style.marginTop = "12px";
  box.appendChild(go);
  outlet.appendChild(box);
}

export function registerArchivedRoutes(router) {
  for (const path of ARCHIVED_PATHS) router.register(path, (outlet) => archivedView(outlet));
}
