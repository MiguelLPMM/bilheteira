/** The profile's parts, in order (shared by the page and the client tabs). */
export const PROFILE_TABS = ["contact", "calendar", "notifications"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
