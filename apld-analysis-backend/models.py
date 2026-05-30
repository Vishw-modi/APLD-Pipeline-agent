"""
Pydantic v2 models for the APLD Analysis Backend API.
"""

from typing import Optional

from pydantic import BaseModel, Field


class BusinessRule(BaseModel):
    id: str
    parameter: str
    description: str
    value: str
    enabled: bool


class AnalyzeRequest(BaseModel):
    session_id: str
    analysis_type: str = Field(description="e.g. 'switch'")
    analysis_name: str = Field(description="e.g. 'Switch Analysis'")
    dataset_name: Optional[str] = Field(default=None, description="CSV stem without extension")
    user_question: str = Field(description="Freeform natural-language question")
    business_rules: list[BusinessRule]


class ColumnInfo(BaseModel):
    name: str
    dtype: str


class ChartArtifact(BaseModel):
    title: str
    description: str
    url: str


class ResultOverview(BaseModel):
    dataset_name: str
    total_rows: int
    total_columns: int
    total_patients: Optional[int] = None
    source_total_patients: Optional[int] = None
    patient_id_column: Optional[str] = None
    columns: list[ColumnInfo] = Field(default_factory=list)


class AnalyzeResponse(BaseModel):
    session_id: str
    summary: str = Field(description="3-5 sentence narrative answer")
    key_findings: list[str] = Field(description="3-6 bullet-point insights")
    result_table: dict = Field(description='{"columns": [...], "rows": [[...], ...]}')
    result_overview: ResultOverview
    result_table_url: str
    charts: list[ChartArtifact]
    rules_applied: list[BusinessRule]
    execution_log: list[str]


class DatasetInfo(BaseModel):
    name: str
    row_count: int
    columns: list[ColumnInfo]
    date_range: Optional[dict] = None
    preview: list[dict] = Field(default_factory=list, description="First 3 rows")
    null_counts: dict = Field(default_factory=dict)
    unique_values: dict = Field(default_factory=dict, description="Unique vals for categoricals")
