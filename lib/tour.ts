export const stops = [
  { id: "race", title: "Race for one seat" },
  { id: "seats", title: "Find seats together" },
  { id: "wallet", title: "Open your QR pass" },
  { id: "gate", title: "Check a ticket twice" },
  { id: "builder", title: "Edit the venue" },
  { id: "host", title: "Run the box office" },
] as const;
export type Stop = (typeof stops)[number]["id"];
export type TourEvent =
  | "admitted"
  | "duplicate"
  | "edited"
  | "overview"
  | "booked"
  | "previewed"
  | "published"
  | "presented"
  | "race"
  | "recording";
export const eventName = "encore:tour";
export function tourEvent(name: TourEvent) {
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(eventName, { detail: name }));
}
export const welcomeKey = "encore:tour-choice-v1";
export function rememberChoice(value: "guided" | "explore") {
  try {
    localStorage.setItem(welcomeKey, value);
  } catch {
    /* Access may be disabled in private windows. */
  }
}
export function firstVisit() {
  try {
    return !localStorage.getItem(welcomeKey);
  } catch {
    return true;
  }
}
