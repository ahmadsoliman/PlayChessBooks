// SPDX-License-Identifier: GPL-3.0-or-later
// Shared by the tests that use the landing page.
import { expect, type Page } from '@playwright/test'

/** The demos load after the first screen and are taller than the space kept for them, so on a
 * phone everything below moves down. Wait for them before clicking there: a link or button that
 * moves between press and release gets no click. */
export const demosLoaded = (page: Page) => expect(page.getByTestId('game-demo')).toBeVisible()
