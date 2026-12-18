// Product analytics with PostHog (EU cloud). Off unless VITE_POSTHOG_KEY is
// set, so local development and forks send nothing.
//
// Centers' records are personal data (students' names, phones, payments), so
// on-screen text and form fields are masked in autocapture and session
// recordings, and people are identified only by their account id, never by
// name or email.
import posthog from "posthog-js";

const KEY = (import.meta.env.VITE_POSTHOG_KEY as string | undefined)?.trim() ?? "";
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined)?.trim() || "https://eu.i.posthog.com";

export const analyticsEnabled = KEY !== "";

export function initAnalytics() {
  if (!analyticsEnabled) return;
  posthog.init(KEY, {
    api_host: HOST,
    person_profiles: "identified_only",
    // HashRouter: page views are sent from <PageViews /> on each route change.
    capture_pageview: false,
    capture_pageleave: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    session_recording: { maskAllInputs: true, maskTextSelector: "*" },
  });
}

/** Send a page view; call when the route changes. */
export function pageView() {
  if (analyticsEnabled) posthog.capture("$pageview");
}

/** Link events to the signed-in account (its id only), or forget it on sign-out. */
export function identify(userId: string | null) {
  if (!analyticsEnabled) return;
  if (userId) posthog.identify(userId);
  else posthog.reset();
}

/** Record a named event, e.g. track("payment_recorded", { method: "instapay" }). */
export function track(event: string, props?: Record<string, unknown>) {
  if (analyticsEnabled) posthog.capture(event, props);
}
