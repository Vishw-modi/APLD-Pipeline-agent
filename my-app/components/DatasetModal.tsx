"use client";

import { useEffect, useState } from "react";
import { BackendDatasetInfo, Dataset } from "@/types";
import { X, Database, ChevronRight, Loader2 } from "lucide-react";

const PYTHON_API_BASE = "http://localhost:5000";

interface Props {
  isOpen: boolean;
  analysisName: string;
  onSelect: (datasets: Dataset[]) => void;
  onClose: () => void;
}

export default function DatasetModal({
  isOpen,
  analysisName,
  onSelect,
  onClose,
}: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    const loadDatasets = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const res = await fetch(`${PYTHON_API_BASE}/api/datasets`);
        if (!res.ok) {
          throw new Error(`API error: ${res.status}`);
        }

        const data: BackendDatasetInfo[] = await res.json();
        if (cancelled) return;

        setDatasets(
          data.map((dataset) => ({
            id: dataset.name,
            name: dataset.name,
            description:
              dataset.date_range?.min && dataset.date_range?.max
                ? `${dataset.columns.length} columns • ${dataset.date_range.min} to ${dataset.date_range.max}`
                : `${dataset.columns.length} columns available`,
            recordCount: `${dataset.row_count.toLocaleString()} rows`,
          }))
        );
      } catch (error) {
        console.error("Dataset fetch error:", error);
        if (!cancelled) {
          setLoadError("Could not load datasets from the FastAPI service on port 5000.");
          setDatasets([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadDatasets();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleContinue = () => {
    const selectedDatasets = datasets.filter((d) => selectedIds.includes(d.id));
    if (selectedDatasets.length > 0) onSelect(selectedDatasets);
  };

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-text-primary/40 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative w-full max-w-lg rounded-2xl bg-white shadow-2xl animate-scale-in">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">
              Select Datasets
            </h2>
            <p className="text-sm text-text-secondary mt-0.5">
              Choose data sources for{" "}
              <span className="font-medium text-primary">{analysisName}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface hover:text-text-secondary transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Dataset List */}
        <div className="max-h-[400px] overflow-y-auto p-4 space-y-2">
          {isLoading ? (
            <div className="flex items-center justify-center gap-3 rounded-xl bg-surface p-8 text-sm text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Loading datasets...
            </div>
          ) : loadError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {loadError}
            </div>
          ) : datasets.length === 0 ? (
            <div className="rounded-xl bg-surface p-4 text-sm text-text-secondary">
              No datasets were returned by the backend.
            </div>
          ) : datasets.map((dataset) => {
            const isSelected = selectedIds.includes(dataset.id);
            return (
              <button
                key={dataset.id}
                id={`dataset-${dataset.id}`}
                onClick={() => toggleSelection(dataset.id)}
                className={`w-full flex items-start gap-3 rounded-xl p-4 text-left transition-all duration-200 ${
                  isSelected
                    ? "bg-primary/8 border-2 border-primary shadow-sm"
                    : "bg-surface border-2 border-transparent hover:bg-primary/4 hover:border-border"
                }`}
              >
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    isSelected
                      ? "bg-primary text-white"
                      : "bg-white text-primary border border-border"
                  }`}
                >
                  <Database className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-text-primary text-sm">
                    {dataset.name}
                  </p>
                  <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">
                    {dataset.description}
                  </p>
                  <p className="text-xs text-text-muted mt-1">
                    {dataset.recordCount}
                  </p>
                </div>
                {isSelected && (
                  <div className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-white">
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-text-secondary hover:bg-surface transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleContinue}
            disabled={selectedIds.length === 0}
            className="flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-medium text-white transition-all hover:bg-primary-dark disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Continue
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
