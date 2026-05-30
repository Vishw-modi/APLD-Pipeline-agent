export interface Dataset {
  id: string;
  name: string;
  description: string;
  recordCount: string;
}

export interface BackendDatasetInfo {
  name: string;
  row_count: number;
  columns: { name: string; dtype: string }[];
  date_range?: { min: string; max: string } | null;
  preview: Record<string, unknown>[];
  null_counts: Record<string, number>;
  unique_values: Record<string, string[]>;
}

export interface AnalysisType {
  id: string;
  name: string;
  description: string;
  icon: string; // lucide icon name
  isHighlighted?: boolean; // for Exploratory Bot / Cohort Builder
}

export interface BusinessRule {
  id: string;
  category?: string;
  parameter: string;
  description: string;
  value: string;
  enabled: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "bot";
  content: string;
  timestamp: Date;
}

export interface ChartDataPoint {
  name: string;
  value: number;
  value2?: number;
  fill?: string;
}

export interface TableColumn {
  key: string;
  label: string;
}

export interface TableRow {
  [key: string]: string | number;
}

export interface GeneratedTable {
  name: string;
  description: string;
  link: string;
}

export interface AnalysisResult {
  summary: string;
  insights: string[];
  barChartData: ChartDataPoint[];
  pieChartData: ChartDataPoint[];
  lineChartData: ChartDataPoint[];
  tableColumns: TableColumn[];
  tableRows: TableRow[];
  downloadLink: string;
  barChartTitle: string;
  pieChartTitle: string;
  lineChartTitle: string;
  tableTitle: string;
  generatedTables?: GeneratedTable[];
}

// ── AI Analysis Backend Response Types ──────────────────────────────────────

export interface ChartArtifact {
  title: string;
  description: string;
  url: string;
}

export interface ResultOverviewColumn {
  name: string;
  dtype: string;
}

export interface ResultOverview {
  dataset_name: string;
  total_rows: number;
  total_columns: number;
  total_patients?: number | null;
  source_total_patients?: number | null;
  patient_id_column?: string | null;
  columns: ResultOverviewColumn[];
}

export interface AIAnalysisResult {
  session_id: string;
  summary: string;
  key_findings: string[];
  result_table: {
    columns: string[];
    rows: (string | number)[][];
  };
  result_overview: ResultOverview;
  result_table_url: string;
  charts: ChartArtifact[];
  rules_applied: BusinessRule[];
  execution_log: string[];
}

export type AnalysisPhase =
  | "chat"
  | "rules"
  | "refine"
  | "confirm"
  | "running"
  | "results";
