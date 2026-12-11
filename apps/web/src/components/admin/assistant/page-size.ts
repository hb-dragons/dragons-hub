/**
 * Rows per page of the unanswered backlog. Its own module because the server
 * page needs it to prefetch the first page, and a value exported from a
 * `"use client"` file reaches a server component as a client reference, not
 * as the number.
 */
export const UNANSWERED_PAGE_SIZE = 50;
