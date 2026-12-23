// SPDX-License-Identifier: GPL-3.0-or-later
// Registers the offline helper (sw.js, built by vite-plugin-pwa with injectRegister off). It
// does what the plugin's registerSW.js did, but catches a refused registration: private
// windows, strict privacy settings and some extensions refuse it, and the site works without
// it, so the refusal isn't an error worth reporting.

export function registerServiceWorker(
  enabled: boolean = import.meta.env.PROD,
  container: ServiceWorkerContainer | undefined = navigator.serviceWorker,
): void {
  if (!enabled || !container) return
  const register = () => {
    container.register('/sw.js', { scope: '/' }).catch(() => {})
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
