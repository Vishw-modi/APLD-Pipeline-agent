"""
Dataset loading, caching, and schema introspection for the APLD Analysis Backend.
"""

import os
import pandas as pd
from models import DatasetInfo, ColumnInfo

DATA_DIR = os.getenv("DATA_DIR", "./data")
SINGLE_DATASET_NAME = os.getenv("SINGLE_DATASET_NAME", "").strip()

# Module-level cache: dataset name -> DataFrame
_cache: dict[str, pd.DataFrame] = {}

# Categorical columns whose unique values we expose to the agent
_CATEGORICAL_COLS = ["drug_name", "payer_type", "prescriber_specialty", "patient_gender", "patient_state"]


def _discover_dataset_names() -> list[str]:
    if not os.path.isdir(DATA_DIR):
        return []

    return sorted(
        filename[:-4]
        for filename in os.listdir(DATA_DIR)
        if filename.endswith(".csv")
    )


def resolve_dataset_name(requested_name: str | None = None) -> str:
    """
    Resolve the dataset that the service should use.

    Priority:
    1. SINGLE_DATASET_NAME env var, if configured
    2. Explicitly requested dataset name
    3. The only CSV present in DATA_DIR
    """
    if requested_name and requested_name.strip().lower() == "unknown dataset":
        requested_name = None

    available = _discover_dataset_names()

    if SINGLE_DATASET_NAME:
        if SINGLE_DATASET_NAME not in available:
            raise FileNotFoundError(
                f"Configured dataset '{SINGLE_DATASET_NAME}' was not found in {DATA_DIR}"
            )
        return SINGLE_DATASET_NAME

    if requested_name:
        if requested_name not in available:
            raise FileNotFoundError(f"Dataset '{requested_name}' not found in {DATA_DIR}")
        return requested_name

    if len(available) == 1:
        return available[0]

    if not available:
        raise FileNotFoundError(f"No CSV datasets found in {DATA_DIR}")

    raise FileNotFoundError(
        "Multiple datasets are available. Set SINGLE_DATASET_NAME or pass dataset_name explicitly."
    )


def load_dataset(name: str) -> pd.DataFrame:
    """
    Load a dataset CSV by stem name (no .csv extension).
    Parses service_date as datetime. Results are cached.
    """
    resolved_name = resolve_dataset_name(name)

    if resolved_name in _cache:
        return _cache[resolved_name]

    path = os.path.join(DATA_DIR, f"{resolved_name}.csv")
    if not os.path.exists(path):
        raise FileNotFoundError(f"Dataset '{resolved_name}' not found at {path}")

    read_csv_kwargs = {}
    preview_df = pd.read_csv(path, nrows=5)
    if "service_date" in preview_df.columns:
        read_csv_kwargs["parse_dates"] = ["service_date"]

    df = pd.read_csv(path, **read_csv_kwargs)
    _cache[resolved_name] = df
    return df


def get_dataset_info(name: str) -> DatasetInfo:
    """
    Return metadata about a dataset: row count, columns, date range,
    preview rows, null counts, and unique categorical values.
    """
    resolved_name = resolve_dataset_name(name)
    df = load_dataset(resolved_name)

    columns = [ColumnInfo(name=col, dtype=str(df[col].dtype)) for col in df.columns]

    date_range = None
    if "service_date" in df.columns:
        date_range = {
            "min": str(df["service_date"].min().date()),
            "max": str(df["service_date"].max().date()),
        }

    preview = df.head(3).fillna("").to_dict(orient="records")
    # Convert Timestamps to strings for JSON serialization
    for row in preview:
        for k, v in row.items():
            if isinstance(v, pd.Timestamp):
                row[k] = str(v.date())

    null_counts = df.isnull().sum().to_dict()
    null_counts = {k: int(v) for k, v in null_counts.items() if v > 0}

    unique_values = {}
    for col in _CATEGORICAL_COLS:
        if col in df.columns:
            vals = df[col].dropna().unique().tolist()
            unique_values[col] = sorted([str(v) for v in vals])

    return DatasetInfo(
        name=resolved_name,
        row_count=len(df),
        columns=columns,
        date_range=date_range,
        preview=preview,
        null_counts=null_counts,
        unique_values=unique_values,
    )


def list_datasets() -> list[DatasetInfo]:
    """
    Discover and return metadata for all CSV files in DATA_DIR.
    """
    datasets = []
    if not os.path.isdir(DATA_DIR):
        return datasets

    names = [resolve_dataset_name()] if SINGLE_DATASET_NAME else _discover_dataset_names()

    for name in names:
        try:
            datasets.append(get_dataset_info(name))
        except Exception:
            pass  # skip malformed files

    return datasets


def get_schema_summary(df: pd.DataFrame) -> str:
    """
    Build a plain-text schema summary for the Gemini agent.
    Includes column info and exactly one example row.
    """
    lines = []
    lines.append(f"DATASET SCHEMA SUMMARY")
    lines.append(f"Row count: {len(df):,}")
    lines.append("")

    lines.append("COLUMNS AND DATATYPES:")
    for col in df.columns:
        lines.append(f"  - {col} ({df[col].dtype})")
    lines.append("")

    lines.append("EXAMPLE ROW (1st row):")
    preview_str = df.head(1).to_string(index=False)
    lines.append(preview_str)
    lines.append("")

    return "\n".join(lines)
