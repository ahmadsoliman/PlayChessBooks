// SPDX-License-Identifier: GPL-3.0-or-later
// The few things the tests use from Node that the Workers types don't have.
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
}
declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string)
    exec(sql: string): void
    prepare(sql: string): { all(...args: unknown[]): Array<Record<string, unknown>> }
  }
}
