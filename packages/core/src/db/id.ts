import { v7 } from 'uuid';

/** UUIDv7: unique across laptops, and sorts by creation time. */
export function newId(): string {
  return v7();
}
