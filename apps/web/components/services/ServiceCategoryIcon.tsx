import type { ReactNode } from "react";
import type { ServiceParentId } from "@barbercue/shared";

// Line icons for the parent categories: same 24px grid, currentColor and 1.8 stroke as DashIcon.
const PATHS: Record<ServiceParentId | "all", ReactNode> = {
  all: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></>,
  hair: <><circle cx="6.5" cy="18" r="2.6" /><circle cx="17.5" cy="18" r="2.6" /><path d="M8 15.9 17 3.5M16 15.9 7 3.5" /></>,
  beard: <><path d="M4 4.5h16v5H4zM10.3 9.5h3.4V21h-3.4z" /><path d="M7.5 4.5v5M16.5 4.5v5" /></>,
  skin: <><path d="M12 3.5c4.4 0 7 3 7 7.5 0 5.2-3.2 9.5-7 9.5S5 16.2 5 11c0-4.5 2.6-7.5 7-7.5z" /><path d="M8.8 11h.01M15.2 11h.01M9.5 15.2c1.5 1.2 3.5 1.2 5 0" /></>,
  waxing: <><path d="M4 11h13v5.5A3.5 3.5 0 0 1 13.5 20h-6A3.5 3.5 0 0 1 4 16.5z" /><path d="M3 11h15M10.5 11 19 3.5" /></>,
  nails: <><path d="M8.5 11V7a3.5 3.5 0 0 1 7 0v4" /><path d="M7 11h10v8a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19z" /></>,
  makeup: <><path d="M9 12h6v8.5H9z" /><path d="M10 12V7.5l4-3.5v8" /></>,
  massage: <><path d="M12 19c-5 0-8-2.5-9-6.5 2.5-.3 4.5.3 6 1.7C8.7 10.5 10 7.5 12 5c2 2.5 3.3 5.5 3 9.2 1.5-1.4 3.5-2 6-1.7-1 4-4 6.5-9 6.5z" /></>,
  packages: <><path d="m12 3.5 8 4v9l-8 4-8-4v-9z" /><path d="m4 7.5 8 4 8-4M12 11.5v9" /></>,
  other: <path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.5l-1.8-5.9-5.7-1.8L10.2 9z" />,
};

export function ServiceCategoryIcon({ id, size = 24 }: { id: ServiceParentId | "all"; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[id]}
    </svg>
  );
}
