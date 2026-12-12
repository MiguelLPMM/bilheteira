/** How the session lists show (Sessions page and history), remembered in cookies. */
export type BrowserView = "list" | "grid";
export type BrowserOrder = "desc" | "asc";
export const VIEW_COOKIE = "sessions-view";
export const ORDER_COOKIE = "sessions-order";

export const toView = (v: string | undefined): BrowserView => (v === "grid" ? "grid" : "list");
export const toOrder = (v: string | undefined): BrowserOrder => (v === "asc" ? "asc" : "desc");
