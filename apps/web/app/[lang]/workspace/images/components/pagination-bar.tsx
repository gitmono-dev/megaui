"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ImagesText } from "../types";
import { buildPageNumbers, interpolate } from "./image-format";
import styles from "../images.module.css";

interface PaginationBarProps {
  page: number;
  perPage: number;
  total: number;
  itemCount: number;
  text: ImagesText;
  pageSizeOptions?: number[];
  onPageChange: (nextPage: number) => void;
  onPerPageChange?: (nextPerPage: number) => void;
  isFetching?: boolean;
}

const DEFAULT_PAGE_SIZES = [5, 10, 20, 50];

export function PaginationBar({
  page,
  perPage,
  total,
  itemCount,
  text,
  pageSizeOptions = DEFAULT_PAGE_SIZES,
  onPageChange,
  onPerPageChange,
  isFetching = false,
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, perPage)));
  const start = total === 0 || itemCount === 0 ? 0 : (page - 1) * perPage + 1;
  const end = total === 0 || itemCount === 0 ? 0 : Math.min(total, start + itemCount - 1);
  const pages = buildPageNumbers(page, totalPages);

  return (
    <div
      className={styles.paginationBar}
      data-mega-images="pagination"
      aria-busy={isFetching}
    >
      <div className={styles.paginationMeta}>
        <span className={styles.paginationRange}>
          {interpolate(text.paginationRange, { start, end, total })}
        </span>
        {onPerPageChange ? (
          <label className={styles.perPageControl}>
            <span>{text.perPage}</span>
            <select
              aria-label={text.perPage}
              value={perPage}
              onChange={(event) => onPerPageChange(Number(event.target.value))}
              className={styles.perPageSelect}
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <nav className={styles.paginationControls} aria-label="Pagination">
        <button
          type="button"
          data-mega-control="images-page-prev"
          className={styles.pageButton}
          disabled={page <= 1 || isFetching}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft size={14} aria-hidden="true" />
          <span>{text.previousPage}</span>
        </button>

        <div className={styles.pageNumbers}>
          {pages.map((entry, index) =>
            entry === "ellipsis" ? (
              <span key={`ellipsis-${index}`} className={styles.pageEllipsis} aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                data-mega-control="images-page-num"
                aria-current={entry === page ? "page" : undefined}
                className={
                  entry === page
                    ? `${styles.pageNumber} ${styles.pageNumberActive}`
                    : styles.pageNumber
                }
                disabled={isFetching}
                onClick={() => onPageChange(entry)}
              >
                {entry}
              </button>
            ),
          )}
        </div>

        <button
          type="button"
          data-mega-control="images-page-next"
          className={styles.pageButton}
          disabled={page >= totalPages || isFetching}
          onClick={() => onPageChange(page + 1)}
        >
          <span>{text.nextPage}</span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
