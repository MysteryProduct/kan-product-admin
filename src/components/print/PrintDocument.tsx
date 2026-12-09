"use client";

import Image from "next/image";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { thaiBahtText } from "@/lib/thai-baht-text";
import { paginate } from "./paginate";

/*
 * The shared A4 print sheet (TASK-0409): canvas Kicp3N9HMnAANn1Y3ShCav, page "เอกสาร A4".
 * Pages are built from measured heights as soon as the data and the fonts are there, so the Print button,
 * `?print=1` and Ctrl+P all print the same pages (`beforeprint` cannot wait for fonts).
 */

const PAGE_H = 1123;
const BANDS = 16; // charcoal 12 + orange 4
const PAD_TOP = 24;
const PAD_BOTTOM = 32;
const GAP = 16;
/** Spare height kept on every page for browser and print-scale differences. */
const SAFETY = 24;
const LIMIT = PAGE_H - BANDS - PAD_TOP - PAD_BOTTOM - SAFETY;
const WEIGHTS = ["400", "500", "600", "700"];

export interface PrintColumn {
  label: ReactNode;
  /** Fixed width in px; the one column without a width takes the rest. */
  width?: number;
  /** Right-aligned, tabular and never broken: amounts and quantities. */
  end?: boolean;
  /** Name and free-text cells: may break inside a long code or file name. */
  wrap?: boolean;
}

export interface PrintRow {
  key: string;
  cells: ReactNode[];
}

export interface PrintDocumentProps {
  /** Title and code repeated in the continuation header of later pages. */
  title: string;
  code: string;
  /** Everything above the table on the first page (letterhead, parties, facts). */
  head: ReactNode;
  columns: PrintColumn[];
  rows: PrintRow[];
  /** Totals, words, payment and notes after the table on the last page. */
  closing?: ReactNode;
  /** Kept at the bottom of the last page, above the footer (signatures). */
  bottom?: ReactNode;
  /** Left side of the footer; the right side is `หน้า x/N`. */
  footer: ReactNode;
  /** The last page's footer when it says more (item and piece counts); one line, like `footer`. */
  footerLast?: ReactNode;
  /** Called once the pages are built from measured heights. */
  onReady?: () => void;
}

function sameplan(a: number[][], b: number[][]) {
  return (
    a.length === b.length &&
    a.every(
      (page, i) =>
        page.length === b[i].length && page.every((row, j) => row === b[i][j]),
    )
  );
}

export default function PrintDocument(props: PrintDocumentProps) {
  const {
    title,
    code,
    head,
    columns,
    rows,
    closing,
    bottom,
    footer,
    footerLast,
    onReady,
  } = props;
  const [mounted, setMounted] = useState(false);
  const [fonts, setFonts] = useState(false);
  const [plan, setPlan] = useState<number[][]>(() => [rows.map((_, i) => i)]);
  // null until measured: the unmeasured single page, like a last page whose closing block is too tall,
  // flows past its sheet instead of clipping (TASK-0409 F3, F4).
  const [flowLast, setFlowLast] = useState<boolean | null>(null);
  const measure = useRef<HTMLDivElement>(null);
  const readyCalled = useRef(false);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => setMounted(true), []);

  // Measuring before the face is used gives fallback-font heights: load every weight first.
  useEffect(() => {
    if (!mounted || !measure.current) return;
    let active = true;
    const family = getComputedStyle(measure.current)
      .fontFamily.split(",")[0]
      .trim();
    Promise.all(
      WEIGHTS.map((weight) =>
        document.fonts.load(`${weight} 14px ${family}`, "กขค ABC 123"),
      ),
    )
      .then(() => document.fonts.ready)
      .catch(() => undefined)
      .then(() => {
        if (active) setFonts(true);
      });
    return () => {
      active = false;
    };
  }, [mounted]);

  useLayoutEffect(() => {
    const box = measure.current;
    if (!fonts || !box) return;
    const height = (name: string) => {
      const element = box.querySelector(`[data-m="${name}"]`);
      return element ? element.getBoundingClientRect().height : 0;
    };
    const rowHeights = [...box.querySelectorAll("[data-m=table] tbody tr")].map(
      (row) => row.getBoundingClientRect().height,
    );
    const thead = height("thead");
    const foot = height("foot");
    const closingH = height("closing");
    const bottomH = height("bottom");
    const result = paginate({
      rows: rowHeights,
      rooms: {
        first: LIMIT - height("first") - GAP - thead - GAP - foot,
        next: LIMIT - height("next") - GAP - thead - GAP - foot,
      },
      closing: (closingH ? GAP + closingH : 0) + (bottomH ? GAP + bottomH : 0),
    });
    if (!sameplan(result.pages, plan)) setPlan(result.pages);
    else if (result.closingTooTall !== flowLast)
      setFlowLast(result.closingTooTall);
    else if (!readyCalled.current) {
      readyCalled.current = true;
      onReadyRef.current?.();
    }
    // The content props are listed so new data is measured again; the plan check stops the loop.
  }, [
    fonts,
    plan,
    flowLast,
    head,
    columns,
    rows,
    closing,
    bottom,
    footer,
    footerLast,
  ]);

  if (!mounted) return null;

  const table = (indexes: number[], measured = false) => (
    <table className="ka-print-table" data-m={measured ? "table" : undefined}>
      <colgroup>
        {columns.map((column, i) => (
          <col
            key={i}
            style={column.width ? { width: column.width } : undefined}
          />
        ))}
      </colgroup>
      <thead data-m={measured ? "thead" : undefined}>
        <tr>
          {columns.map((column, i) => (
            <th key={i} className={column.end ? "ka-print-end" : undefined}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {indexes.map((index) => (
          <tr
            key={rows[index].key}
            className={index % 2 ? "ka-print-z" : undefined}
          >
            {rows[index].cells.map((cell, i) => (
              <td
                key={i}
                className={
                  columns[i]?.end
                    ? "ka-print-end"
                    : columns[i]?.wrap
                      ? "ka-print-wrap"
                      : undefined
                }
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  const pageFoot = (page: number, total: number, measured = false) => (
    <footer className="ka-print-foot" data-m={measured ? "foot" : undefined}>
      <span>{page === total && footerLast ? footerLast : footer}</span>
      <span className="ka-print-num">
        หน้า {page}/{total}
      </span>
    </footer>
  );
  const continuation = (page: number, total: number, measured = false) => (
    <div className="ka-print-cont" data-m={measured ? "next" : undefined}>
      <Image
        src="/kan-product-mark.png"
        alt=""
        width={28}
        height={28}
        priority
      />
      <span className="ka-print-cont__t">
        {title} <span className="ka-print-code">{code}</span> (ต่อ)
      </span>
      <span className="ka-print-label ka-print-num">
        หน้า {page}/{total}
      </span>
    </div>
  );
  const all = rows.map((_, i) => i);
  const total = plan.length;

  return createPortal(
    <div className="ka-print-doc" aria-hidden="true">
      <div className="ka-print-measure" ref={measure}>
        <div data-m="first">{head}</div>
        {continuation(99, 99, true)}
        {table(all, true)}
        {closing ? (
          <div className="ka-print-closing" data-m="closing">
            {closing}
          </div>
        ) : null}
        {bottom ? <div data-m="bottom">{bottom}</div> : null}
        {pageFoot(99, 99, true)}
      </div>
      {plan.map((indexes, i) => {
        const last = i === total - 1;
        return (
          <section
            className={
              last && flowLast !== false
                ? "ka-print-page ka-print-page--flow"
                : "ka-print-page"
            }
            key={i}
          >
            <div className="ka-print-band" />
            <div className="ka-print-body">
              {i === 0 ? head : continuation(i + 1, total)}
              {table(indexes)}
              {last && closing ? (
                <div className="ka-print-closing">{closing}</div>
              ) : null}
              {last && bottom ? (
                <div className="ka-print-bottom">{bottom}</div>
              ) : null}
              {pageFoot(i + 1, total)}
            </div>
          </section>
        );
      })}
    </div>,
    document.body,
  );
}

/* ---------- shared parts ---------- */

export interface PrintShop {
  name?: string | null;
  address?: string | null;
  tax_id?: string | null;
  branch_code?: string | null;
  phone?: string | null;
}

/** First-page letterhead: logo and shop on the left, title, code and facts on the right. Empty shop values print nothing. */
export function PrintLetterhead({
  shop,
  title,
  subtitle,
  code,
  meta,
}: {
  shop?: PrintShop | null;
  title: string;
  subtitle?: string;
  code: string;
  meta: [string, ReactNode][];
}) {
  const line = [
    shop?.address,
    shop?.tax_id && `เลขประจำตัวผู้เสียภาษี ${shop.tax_id}`,
    shop?.branch_code && `สาขา ${shop.branch_code}`,
    shop?.phone && `โทร ${shop.phone}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="ka-print-lh">
      <div className="ka-print-lh__shop">
        <Image
          src="/kan-product-logo.png"
          alt=""
          width={144}
          height={56}
          className="ka-print-lh__logo"
          priority
        />
        {shop?.name ? <p className="ka-print-lh__name">{shop.name}</p> : null}
        {line ? <p className="ka-print-label">{line}</p> : null}
      </div>
      <div className="ka-print-lh__doc">
        <div>
          <p className="ka-print-lh__title">{title}</p>
          {subtitle ? (
            <p className="ka-print-label ka-print-lh__sub">{subtitle}</p>
          ) : null}
        </div>
        <p className="ka-print-lh__code ka-print-num">{code}</p>
        <dl className="ka-print-kv ka-print-kv--end">
          {meta.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="ka-print-num">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/** A small group heading in the document-code colour. */
export function PrintGroupHead({ children }: { children: ReactNode }) {
  return <p className="ka-print-gh">{children}</p>;
}

/** Right-hand totals list; the last line is the grand total between a 2px rule and a double rule. */
export function PrintTotals({
  items,
  grand,
}: {
  items: [string, string][];
  grand: [string, string];
}) {
  return (
    <dl className="ka-print-sum">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
      <div className="ka-print-sum__g">
        <dt>{grand[0]}</dt>
        <dd>{grand[1]}</dd>
      </div>
    </dl>
  );
}

/** Full-width "จำนวนเงินรวม (ตัวอักษร)" row from the same amount as the grand total. */
export function PrintAmountWords({ amount }: { amount: number }) {
  return (
    <div className="ka-print-words">
      <span className="ka-print-label">จำนวนเงินรวม (ตัวอักษร)</span>
      <span className="ka-print-words__t">({thaiBahtText(amount)})</span>
    </div>
  );
}

/** Signature boxes with dashed lines. */
export function PrintSignatures({ labels }: { labels: string[] }) {
  return (
    <div className="ka-print-sig">
      {labels.map((label) => (
        <div key={label}>
          <i />
          <p className="ka-print-label">
            {label}
            <br />
            วันที่ ____/____/______
          </p>
        </div>
      ))}
    </div>
  );
}

/** A bordered status word; the word carries the meaning, the colour only helps. */
export function PrintStamp({
  tone,
  children,
}: {
  tone: "success" | "neutral" | "warning" | "danger";
  children: ReactNode;
}) {
  return (
    <span className={`ka-print-stamp ka-print-stamp--${tone}`}>{children}</span>
  );
}
