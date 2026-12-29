// SPDX-License-Identifier: GPL-3.0-or-later
// The one thing the tests use from Node that the Workers types don't have.
declare module 'node:crypto' {
  interface Hash {
    update(data: Uint8Array): Hash
    digest(): Uint8Array<ArrayBuffer>
  }
  export function createHash(name: 'md5' | 'sha256'): Hash
}
