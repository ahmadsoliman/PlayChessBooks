// SPDX-License-Identifier: GPL-3.0-or-later
/** Cloudflare Turnstile's public site key (VITE_TURNSTILE_SITE_KEY); unset turns it off. */
export const TURNSTILE_SITE_KEY =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || undefined
