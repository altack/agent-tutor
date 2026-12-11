/**
 * Pages the review read from the web, when the creator allowed it.
 *
 * Everything a creator adds is stored as a file and kept by its path under the
 * uploads; a page the review's author read is kept by its address instead,
 * because the builder cannot write uploads. That is the whole difference, so
 * it is how one is told from the other: on the course's source list, on its
 * page, and when a rebuild reads its sources (it skips them; the review reads
 * the web again if the creator allows it).
 */
export const isReviewPage = (uri: string): boolean => /^https?:\/\//i.test(uri);
