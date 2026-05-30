"use client";

import { AIAnalysisResult } from "@/types";
import {
  BarChart3,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Download,
  ImageIcon,
  Table2,
  Terminal,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface Props {
  result: AIAnalysisResult;
  analysisName: string;
  pythonApiBase: string;
}

interface FullTableData {
  columns: string[];
  rows: string[][];
}

interface QuickGraphData {
  data: { name: string; value: number }[];
  labelKey: string;
  valueKey: string;
}

interface CohortCounts {
  totalPatients: number | null;
  eligiblePatients: number | null;
  switchers: number | null;
}

function isNumericColumn(colName: string): boolean {
  const lower = colName.toLowerCase();
  return /rate|percent|%|count|patients|n_|total|switch/.test(lower);
}

function isRateColumn(colName: string): boolean {
  const lower = colName.toLowerCase();
  return /rate|percent|%/.test(lower);
}

function isCountColumn(colName: string): boolean {
  const lower = colName.toLowerCase();
  return /count|patients|n_|total/.test(lower);
}

function formatCell(value: unknown, colName: string): string {
  if (value === null || value === undefined || value === "") return "-";

  const num = typeof value === "number" ? value : Number(value);

  if (isRateColumn(colName) && !Number.isNaN(num)) {
    return `${num.toFixed(1)}%`;
  }

  if (isCountColumn(colName) && !Number.isNaN(num)) {
    return Number.isInteger(num)
      ? num.toLocaleString()
      : Math.round(num).toLocaleString();
  }

  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(2);
  }

  return String(value);
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const nextChar = text[index + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      currentRow.push(currentCell);
      currentCell = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && nextChar === "\n") {
        index += 1;
      }
      currentRow.push(currentCell);
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = "";
      continue;
    }

    currentCell += char;
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

function deriveQuickGraphData(fullTableData: FullTableData | null): QuickGraphData | null {
  if (!fullTableData || fullTableData.columns.length === 0 || fullTableData.rows.length === 0) {
    return null;
  }

  const numericColumnIndex = fullTableData.columns.findIndex((_, columnIndex) =>
    fullTableData.rows.some((row) => {
      const value = row[columnIndex];
      return value !== undefined && value !== null && value !== "" && !Number.isNaN(Number(value));
    })
  );

  if (numericColumnIndex === -1) {
    return null;
  }

  const labelColumnIndex = fullTableData.columns.findIndex(
    (_, columnIndex) => columnIndex !== numericColumnIndex
  );

  const grouped = new Map<string, number>();
  for (const [rowIndex, row] of fullTableData.rows.entries()) {
    const label =
      labelColumnIndex >= 0
        ? String(row[labelColumnIndex] ?? `Row ${rowIndex + 1}`)
        : `Row ${rowIndex + 1}`;
    const numericValue = Number(row[numericColumnIndex]);

    if (!Number.isNaN(numericValue)) {
      grouped.set(label, (grouped.get(label) ?? 0) + numericValue);
    }
  }

  const data = Array.from(grouped.entries())
    .slice(0, 12)
    .map(([name, value]) => ({ name, value: Number(value.toFixed(2)) }));

  if (data.length === 0) {
    return null;
  }

  return {
    data,
    labelKey: fullTableData.columns[labelColumnIndex] ?? "Row",
    valueKey: fullTableData.columns[numericColumnIndex],
  };
}

function extractMetricValue(table: FullTableData | null, patterns: string[]): number | null {
  if (!table) {
    return null;
  }

  for (const row of table.rows) {
    const rowText = row.map((cell) => String(cell ?? "").toLowerCase());
    const matchesMetric = patterns.some((pattern) =>
      rowText.some((value) => value.includes(pattern))
    );

    if (!matchesMetric) {
      continue;
    }

    const numericValue = row
      .map((cell) => Number(cell))
      .find((value) => !Number.isNaN(value) && value >= 0);

    if (numericValue !== undefined) {
      return numericValue;
    }
  }

  return null;
}

function deriveCohortCounts(
  fullTableData: FullTableData | null,
  previewTableData: FullTableData | null,
  sourceTotalPatients: number | null | undefined,
  resultTotalPatients: number | null | undefined
): CohortCounts {
  const totalPatients =
    sourceTotalPatients ??
    extractMetricValue(fullTableData, ["total patients", "overall patients", "full patient pull", "all patients"]) ??
    extractMetricValue(previewTableData, ["total patients", "overall patients", "full patient pull", "all patients"]) ??
    null;

  const eligiblePatients =
    extractMetricValue(fullTableData, ["overall eligible patients", "eligible patients", "overall eligible"]) ??
    extractMetricValue(previewTableData, ["overall eligible patients", "eligible patients", "overall eligible"]) ??
    resultTotalPatients ??
    null;

  const switchers =
    extractMetricValue(fullTableData, ["number of switchers", "overall switchers", "switchers"]) ??
    extractMetricValue(previewTableData, ["number of switchers", "overall switchers", "switchers"]) ??
    null;

  return {
    totalPatients:
      totalPatients !== null && eligiblePatients !== null && totalPatients < eligiblePatients
        ? eligiblePatients
        : totalPatients,
    eligiblePatients,
    switchers,
  };
}

function derivePatientCountChartData(counts: CohortCounts): QuickGraphData | null {
  const data = [
    counts.totalPatients !== null
      ? { name: "Total Patients", value: counts.totalPatients }
      : null,
    counts.eligiblePatients !== null
      ? { name: "Eligible Patients", value: counts.eligiblePatients }
      : null,
    counts.switchers !== null
      ? { name: "Switchers", value: counts.switchers }
      : null,
  ].filter((item): item is { name: string; value: number } => item !== null);

  if (data.length === 0) {
    return null;
  }

  return {
    data,
    labelKey: "Patient Group",
    valueKey: "Patients",
  };
}

export default function AIResultsDashboard({
  result,
  analysisName,
  pythonApiBase,
}: Props) {
  const [showLog, setShowLog] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);
  const [fullTable, setFullTable] = useState<FullTableData | null>(null);
  const [isLoadingFullTable, setIsLoadingFullTable] = useState(false);
  const [fullTableError, setFullTableError] = useState<string | null>(null);

  const ROW_CAP = 50;
  const previewTotalRows = result.result_table.rows.length;
  const hasMorePreviewRows = previewTotalRows > ROW_CAP;

  const visibleRows = useMemo(() => {
    if (showAllRows || !hasMorePreviewRows) return result.result_table.rows;
    return result.result_table.rows.slice(0, ROW_CAP);
  }, [result.result_table.rows, showAllRows, hasMorePreviewRows]);

  const hasResultTable =
    result.result_table.columns.length > 0 && result.result_table.rows.length > 0;

  const fallbackFullTable = useMemo<FullTableData | null>(() => {
    if (!hasResultTable) return null;
    return {
      columns: result.result_table.columns,
      rows: result.result_table.rows.map((row) => row.map((cell) => String(cell ?? ""))),
    };
  }, [hasResultTable, result.result_table.columns, result.result_table.rows]);

  useEffect(() => {
    let cancelled = false;

    async function loadFullTable() {
      if (!result.result_table_url) {
        setFullTable(fallbackFullTable);
        setFullTableError(null);
        return;
      }

      setIsLoadingFullTable(true);
      setFullTableError(null);

      try {
        const response = await fetch(`${pythonApiBase}${result.result_table_url}`);
        if (!response.ok) {
          throw new Error(`Could not load CSV (${response.status})`);
        }

        const csvText = await response.text();
        const parsed = parseCsv(csvText);
        const [columns = [], ...rows] = parsed;

        if (!cancelled) {
          setFullTable({ columns, rows });
        }
      } catch (error) {
        if (!cancelled) {
          setFullTable(fallbackFullTable);
          setFullTableError(
            error instanceof Error
              ? error.message
              : "Could not load the full result table."
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingFullTable(false);
        }
      }
    }

    loadFullTable();

    return () => {
      cancelled = true;
    };
  }, [fallbackFullTable, pythonApiBase, result.result_table_url]);

  const fullTableData = fullTable ?? fallbackFullTable;
  const previewTableData = useMemo<FullTableData | null>(() => {
    if (!hasResultTable) {
      return null;
    }

    return {
      columns: result.result_table.columns,
      rows: result.result_table.rows.map((row) => row.map((cell) => String(cell ?? ""))),
    };
  }, [hasResultTable, result.result_table.columns, result.result_table.rows]);
  const isCohortAnalysis = analysisName.toLowerCase().includes("cohort");
  const cohortCounts = useMemo(
    () =>
      deriveCohortCounts(
        fullTableData,
        previewTableData,
        result.result_overview.source_total_patients,
        result.result_overview.total_patients
      ),
    [
      fullTableData,
      previewTableData,
      result.result_overview.source_total_patients,
      result.result_overview.total_patients,
    ]
  );
  const patientCountChart = useMemo(
    () => derivePatientCountChartData(cohortCounts),
    [cohortCounts]
  );
  const quickGraph = useMemo(
    () => (isCohortAnalysis ? null : deriveQuickGraphData(fullTableData)),
    [fullTableData, isCohortAnalysis]
  );

  return (
    <div className="space-y-6 animate-slide-up">
      <div className="rounded-2xl bg-gradient-to-br from-primary to-primary-light p-8 text-white shadow-elevated">
        <div className="flex items-start gap-4">
          <TrendingUp className="mt-0.5 h-7 w-7 shrink-0" />
          <div>
            <h2 className="text-xl font-bold tracking-tight">
              Analysis Complete - {analysisName}
            </h2>
            <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-white/90">
              {result.summary}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-subtle">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-text-primary">
          <TrendingUp className="h-4 w-4 text-primary" />
          Key Findings
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {result.key_findings.map((finding, idx) => (
            <div
              key={idx}
              className="flex items-start gap-3 rounded-xl bg-surface/50 p-4 transition-colors hover:bg-surface"
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                {idx + 1}
              </span>
              <p className="text-sm leading-relaxed text-text-secondary">
                {finding}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-subtle">
        <h3 className="mb-4 text-sm font-semibold text-text-primary">
          Result Overview
        </h3>
        <div className="grid gap-3 md:grid-cols-4">
          <div className="rounded-xl bg-surface/40 p-4">
            <p className="text-xs uppercase tracking-wide text-text-muted">Dataset</p>
            <p className="mt-2 text-sm font-semibold text-text-primary">
              {result.result_overview.dataset_name}
            </p>
          </div>
          <div className="rounded-xl bg-surface/40 p-4">
            <p className="text-xs uppercase tracking-wide text-text-muted">Result Shape</p>
            <p className="mt-2 text-sm font-semibold text-text-primary">
              {result.result_overview.total_rows.toLocaleString()} rows x{" "}
              {result.result_overview.total_columns.toLocaleString()} columns
            </p>
          </div>
          <div className="rounded-xl bg-surface/40 p-4">
            <p className="text-xs uppercase tracking-wide text-text-muted">Result Patients</p>
            <p className="mt-2 text-sm font-semibold text-text-primary">
              {result.result_overview.total_patients !== undefined &&
              result.result_overview.total_patients !== null
                ? result.result_overview.total_patients.toLocaleString()
                : "Not identified"}
            </p>
          </div>
          <div className="rounded-xl bg-surface/40 p-4">
            <p className="text-xs uppercase tracking-wide text-text-muted">Eligible Patients</p>
            <p className="mt-2 text-sm font-semibold text-text-primary">
              {cohortCounts.eligiblePatients !== null
                ? cohortCounts.eligiblePatients.toLocaleString()
                : "Not identified"}
            </p>
          </div>
        </div>

        {result.result_overview.columns.length > 0 && (
          <div className="mt-5 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface/40">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    Column
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary">
                    Type
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.result_overview.columns.map((column, index) => (
                  <tr
                    key={`${column.name}-${index}`}
                    className="border-t border-border-light"
                  >
                    <td className="px-4 py-3 text-text-primary">{column.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-text-secondary">
                      {column.dtype}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden transition-shadow hover:shadow-subtle">
        <div className="flex items-center justify-between border-b border-border bg-surface/30 px-6 py-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <Table2 className="h-4 w-4 text-primary" />
            Result Table Preview
            {hasResultTable && (
              <span className="ml-1 text-xs font-normal text-text-muted">
                ({previewTotalRows} row{previewTotalRows !== 1 ? "s" : ""})
              </span>
            )}
          </h3>
          {result.result_table_url && (
            <a
              href={`${pythonApiBase}${result.result_table_url}`}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary shadow-sm transition-all hover:bg-surface hover:text-primary"
            >
              <Download className="h-3.5 w-3.5" />
              Download CSV
            </a>
          )}
        </div>

        {hasResultTable ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface/60">
                    {result.result_table.columns.map((col) => (
                      <th
                        key={col}
                        className={`px-6 py-4 text-xs font-semibold uppercase tracking-wider text-text-secondary ${
                          isNumericColumn(col) ? "text-right" : "text-left"
                        }`}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-border-light transition-colors hover:bg-primary/5"
                    >
                      {row.map((cell, cellIdx) => {
                        const colName = result.result_table.columns[cellIdx] || "";
                        return (
                          <td
                            key={cellIdx}
                            className={`px-6 py-3.5 text-text-secondary ${
                              isNumericColumn(colName)
                                ? "text-right font-mono tabular-nums"
                                : "text-left"
                            }`}
                          >
                            {formatCell(cell, colName)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {hasMorePreviewRows && (
              <div className="border-t border-border bg-surface/20 px-6 py-3 text-center">
                <button
                  onClick={() => setShowAllRows(!showAllRows)}
                  className="text-xs font-medium text-primary transition-colors hover:text-primary-dark"
                >
                  {showAllRows ? "Show fewer rows" : `Show all ${previewTotalRows} rows`}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="px-6 py-10 text-center">
            <p className="text-sm italic text-text-muted">
              No result table was generated for this analysis.
            </p>
          </div>
        )}
      </div>

      {isCohortAnalysis && patientCountChart && (
        <div className="rounded-2xl border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-subtle">
          <div className="mb-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <BarChart3 className="h-4 w-4 text-primary" />
              Cohort Volume Chart
            </h3>
            <p className="mt-1 text-xs text-text-muted">
              Visual comparison of total dataset patients, eligible patients, and switchers.
            </p>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={patientCountChart.data}
                margin={{ top: 8, right: 16, left: 0, bottom: 16 }}
              >
                <CartesianGrid stroke="#e7e5e4" strokeDasharray="3 3" />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={{ fill: "#78716c", fontSize: 12 }}
                />
                <YAxis tick={{ fill: "#78716c", fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number) => [
                    Number(value).toLocaleString(),
                    patientCountChart.valueKey,
                  ]}
                />
                <Bar dataKey="value" fill="#0f766e" radius={[8, 8, 0, 0]}>
                  <LabelList
                    dataKey="value"
                    position="top"
                    formatter={(value: number) => Number(value).toLocaleString()}
                    fill="#44403c"
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {quickGraph && (
        <div className="rounded-2xl border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-subtle">
          <div className="mb-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <BarChart3 className="h-4 w-4 text-primary" />
              Quick Graph
            </h3>
            <p className="mt-1 text-xs text-text-muted">
              Auto-generated from the final result table using {quickGraph.valueKey} by{" "}
              {quickGraph.labelKey}.
            </p>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={quickGraph.data}
                margin={{ top: 8, right: 16, left: 0, bottom: 36 }}
              >
                <CartesianGrid stroke="#e7e5e4" strokeDasharray="3 3" />
                <XAxis
                  dataKey="name"
                  angle={-20}
                  textAnchor="end"
                  interval={0}
                  height={68}
                  tick={{ fill: "#78716c", fontSize: 12 }}
                />
                <YAxis tick={{ fill: "#78716c", fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#0f766e" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {result.charts.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-2">
          {result.charts.map((chart, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-subtle"
            >
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
                <ImageIcon className="h-4 w-4 text-primary" />
                {chart.title}
              </h3>
              {chart.description && (
                <p className="mb-3 text-xs text-text-muted">{chart.description}</p>
              )}
              <div className="overflow-hidden rounded-xl border border-border-light bg-surface/20">
                <img
                  src={`${pythonApiBase}${chart.url}`}
                  alt={chart.title}
                  className="h-auto w-full"
                  loading="lazy"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden transition-shadow hover:shadow-subtle">
        <div className="flex items-center justify-between gap-4 border-b border-border bg-surface/30 px-6 py-5">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Table2 className="h-4 w-4 text-primary" />
              Full Output Table
            </h3>
            <p className="mt-1 text-xs text-text-muted">
              Full final result generated by the query, including all rows available in the output CSV.
            </p>
          </div>
          {fullTableData && (
            <span className="text-xs font-medium text-text-secondary">
              {fullTableData.rows.length.toLocaleString()} rows
            </span>
          )}
        </div>

        {isLoadingFullTable ? (
          <div className="px-6 py-10 text-sm text-text-secondary">
            Loading full result table...
          </div>
        ) : fullTableData && fullTableData.columns.length > 0 ? (
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full min-w-max text-sm">
              <thead className="sticky top-0 z-10 bg-surface/60">
                <tr className="border-b border-border">
                  {fullTableData.columns.map((column) => (
                    <th
                      key={column}
                      className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary"
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fullTableData.rows.map((row, rowIndex) => (
                  <tr
                    key={`${rowIndex}-${row.join("|")}`}
                    className={rowIndex % 2 === 0 ? "bg-white" : "bg-surface/10"}
                  >
                    {fullTableData.columns.map((column, cellIndex) => (
                      <td
                        key={`${column}-${cellIndex}-${rowIndex}`}
                        className="whitespace-nowrap px-4 py-3 text-text-secondary"
                      >
                        {formatCell(row[cellIndex], column)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-10 text-center">
            <p className="text-sm italic text-text-muted">
              No full result table could be loaded for this analysis.
            </p>
          </div>
        )}

        {fullTableError && (
          <div className="border-t border-border bg-amber-50 px-6 py-3 text-xs text-amber-700">
            Showing the in-response preview table because the full CSV could not be loaded:{" "}
            {fullTableError}
          </div>
        )}
      </div>

      {result.rules_applied.length > 0 && (
        <div className="rounded-2xl border border-border bg-white p-6 shadow-sm transition-shadow hover:shadow-subtle">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-text-primary">
            <CheckCircle className="h-4 w-4 text-success" />
            Business Rules Applied ({result.rules_applied.length})
          </h3>
          <div className="grid gap-2">
            {result.rules_applied.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center gap-3 rounded-lg bg-surface/50 px-4 py-2.5 text-sm"
              >
                <span className="min-w-[160px] font-medium text-text-primary">
                  {rule.parameter}
                </span>
                <span className="rounded bg-primary/5 px-2 py-0.5 font-mono text-xs text-primary">
                  {rule.value}
                </span>
                <span className="hidden text-xs text-text-muted sm:block">
                  - {rule.description}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {result.execution_log.length > 0 && (
        <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden transition-shadow hover:shadow-subtle">
          <button
            onClick={() => setShowLog(!showLog)}
            className="flex w-full items-center justify-between px-6 py-4 text-sm font-semibold text-text-primary transition-colors hover:bg-surface/30"
          >
            <span className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              Agent Execution Log ({result.execution_log.length} entries)
            </span>
            {showLog ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showLog && (
            <div className="px-6 pb-4">
              <div className="max-h-[400px] space-y-1 overflow-y-auto rounded-xl bg-gray-900 p-4 font-mono text-xs text-green-400">
                {result.execution_log.map((entry, idx) => (
                  <div key={idx} className="flex gap-2">
                    <span className="shrink-0 select-none text-gray-500">
                      [{String(idx + 1).padStart(2, "0")}]
                    </span>
                    <span className="break-all">{entry}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex justify-center gap-4 pb-6 pt-4">
        {result.result_table_url && (
          <a
            href={`${pythonApiBase}${result.result_table_url}`}
            download
            className="group flex items-center gap-2 rounded-xl bg-gradient-to-r from-primary to-primary-light px-8 py-3.5 text-sm font-semibold text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-elevated hover:shadow-primary/20 active:scale-95"
          >
            <Download className="h-5 w-5 transition-transform duration-300 group-hover:-translate-y-0.5" />
            Download Result CSV
          </a>
        )}
      </div>
    </div>
  );
}
