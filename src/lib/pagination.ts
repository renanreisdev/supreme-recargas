export interface PaginatedResult<T> {
  pageItems: T[];
  currentPage: number;
  pageSize: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Slices an array into a bounded page result, clamping out-of-range page numbers safely.
 */
export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number
): PaginatedResult<T> {
  const totalItems = items.length;
  const safeSize = Math.max(1, Math.floor(pageSize) || 25);
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const sliceStart = (currentPage - 1) * safeSize;
  const sliceEnd = Math.min(totalItems, sliceStart + safeSize);

  return {
    pageItems: items.slice(sliceStart, sliceEnd),
    currentPage,
    pageSize: safeSize,
    totalPages,
    totalItems,
    startIndex: totalItems === 0 ? 0 : sliceStart + 1,
    endIndex: sliceEnd
  };
}
