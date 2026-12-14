// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext, type ReactNode } from 'react'

/** The header of the public pages: the app's TopBar in the browser; none (a plain static
 * header) when the build renders them to HTML. */
export const HeaderSlot = createContext<ReactNode>(null)
