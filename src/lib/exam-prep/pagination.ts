/**
 * One page of Learning Zone list rows.
 *
 * This lives in a plain module, not in a `"use client"` component: the server
 * page and the client list both need the number, and a value imported from a
 * client module becomes an opaque client reference on the server (which is how
 * a `limit` of `10` turned into `NaN` and Prisma rejected the query).
 */
export const EXAM_LIST_PAGE_SIZE = 10;
