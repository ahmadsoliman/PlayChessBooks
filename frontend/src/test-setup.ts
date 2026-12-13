// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests keep the library in the browser database, on fake-indexeddb (jsdom has none).
// It must load before Dexie, which looks for IndexedDB once, when it loads.
import 'fake-indexeddb/auto'
import { localRepo } from './lib/localRepo'
import { setRepo } from './lib/repo'

setRepo(localRepo)
