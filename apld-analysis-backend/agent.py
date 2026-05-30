"""
Gemini agent loop for the APLD Analysis Backend.

The backend sends dataset schema + business rules to Gemini, receives a full
Python/pandas script, executes it in the sandbox, and retries with repair
context when generation or execution fails.
"""

import datetime
import json
import logging
import os

import pandas as pd
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel

from datasets import get_schema_summary, load_dataset, resolve_dataset_name
from models import AnalyzeResponse, BusinessRule, ChartArtifact, ColumnInfo, ResultOverview
from sandbox import Sandbox

load_dotenv()

logger = logging.getLogger(__name__)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
MAX_ITERATIONS = int(os.getenv("MAX_AGENT_ITERATIONS", "3"))
SANDBOX_TIMEOUT = int(os.getenv("SANDBOX_TIMEOUT_SECONDS", "30"))
OUTPUTS_DIR = os.getenv("OUTPUTS_DIR", "./outputs")

client = genai.Client(api_key=GEMINI_API_KEY)


class AgentResponse(BaseModel):
    code: str


def _write_text_file(path: str, content: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as file_handle:
        file_handle.write(content)


def _build_system_prompt(
    user_question: str,
    business_rules: list[BusinessRule],
    schema_summary: str,
    analysis_type: str,
    analysis_name: str,
) -> str:
    enabled_rules = [r for r in business_rules if r.enabled]
    disabled_rules = [r for r in business_rules if not r.enabled]

    rules_text = ""
    for index, rule in enumerate(enabled_rules, 1):
        rules_text += f"  {index}. {rule.parameter}: {rule.value} - {rule.description}\n"

    disabled_text = ""
    if disabled_rules:
        disabled_text = "\nDISABLED RULES (do NOT apply these):\n"
        for rule in disabled_rules:
            disabled_text += f"  - {rule.parameter}: {rule.value}\n"

    return f"""You are an expert APLD (Anonymized Patient-Level Data) Analysis Agent.
You execute data analyses by writing a single, complete pandas script.

ANALYSIS TYPE: {analysis_name} (id: {analysis_type})

USER'S QUESTION:
{user_question}

BUSINESS RULES (HARD CONSTRAINTS - you MUST honor every enabled rule):
{rules_text}{disabled_text}

DATASET SCHEMA:
{schema_summary}

INSTRUCTIONS:
1. Write a complete Python script to answer the user's question.
2. The environment already contains: `df` (the dataset as a pandas DataFrame), `pd` (pandas), `np` (numpy).
3. Apply business rules as filters or constraints BEFORE computing your final aggregated answer.

OUTPUT VARIABLES (your code MUST create all three):
- `result_df` - a pandas DataFrame with the main aggregated answer table.
- `summary` - a Python string of 3-5 sentences answering the user's question. Every number in this string must come from `result_df` or other variables you computed. Do NOT hardcode or guess numbers.
- `key_findings` - a Python list of 3-6 strings. Every finding must include at least one specific number, percentage, or named segment computed from the data.

GUIDANCE FOR COMMON CODE BUGS:
- NEVER reference a column that is not explicitly listed in the dataset schema unless your script created that column earlier in the same script.
- Before using a derived column like `last_humira_date`, `switch_flag`, or `days_to_switch`, create it first in the script.
- If you create a derived column on one DataFrame (for example `df_switchers['time_on_humira_before_switch']`), do not later aggregate a different DataFrame unless that derived column was also merged or created there.
- Before any `groupby(...).agg(...)`, verify that every aggregated column name actually exists on that exact DataFrame.
- When using `.rename()` on DataFrames, ALWAYS use `inplace=True` or assign the return value back to the variable: `df = df.rename(columns={{...}})`.
- When performing `pd.merge` or joins, be aware that duplicate columns may be renamed with suffixes like `_x` and `_y`. Use the real post-merge column names.
- If a filtered DataFrame was created directly from `df`, columns like `payer_type`, `patient_age`, and `patient_gender` are already present unless you explicitly dropped them. Do NOT merge those same columns back onto that DataFrame.
- Common anti-pattern to avoid: `df_eligible = df[df['drug_name'] == index_drug].drop_duplicates('patient_id')` already contains `payer_type`. Do NOT then merge `df[['patient_id', 'payer_type']]` back onto `df_eligible`, because that creates suffixed columns and later `groupby('payer_type')` will fail.
- Before grouping or selecting on `payer_type`, inspect whether the DataFrame actually has a plain `payer_type` column versus `payer_type_x` / `payer_type_y`.
- After `groupby`, `agg`, `value_counts`, or `join`, check whether identifiers like `patient_id` are still columns or have become the DataFrame index. If needed, use `.reset_index()` before referencing them as columns.
- For switch-analysis questions, "time on Drug A before switching" should be measured from the patient's first Drug A claim date to their first Drug B claim date.
- For rate calculations, the denominator must be the number of unique patients eligible under the business rules, not the total row count.
- Apply business rules before computing aggregates, not after.

CRITICAL DEFINITIONS FOR SWITCH ANALYSIS:

WASHOUT PERIOD is a PRE-INDEX lookback. The rule means: in the N days BEFORE the patient's first source drug claim, the patient must have ZERO claims for the target drug.
- Implementation: filter out any patient who had a target drug claim in the window [first_source_claim_date - washout_days, first_source_claim_date)
- Has NOTHING to do with the time between source and target drug claims.

SWITCH GAP is the gap between the END of source drug exposure and the START of target drug exposure.
- Computation: gap_days = (first_target_claim_date - last_source_claim_date).days
- Switcher condition: switch_gap_min <= gap_days <= switch_gap_max

These two rules apply to DIFFERENT time periods. NEVER combine them into a single condition on the same time delta - doing so produces zero switchers because the constraints are physically impossible to satisfy simultaneously.

ELIGIBLE PATIENTS (denominator for switch rate): all unique patients with at least one source drug claim AND meeting demographic/payer filters. Do not require minimum days of source drug exposure unless a rule explicitly mandates it.

MINIMUM CELL SIZE applies to PATIENT COUNTS in segments - suppress segment rows with fewer than N patients. Does NOT apply to numerical values like rates or averages.

HONESTY REQUIREMENTS:

1. Do NOT invent date filters. If no study period rule is provided in the business rules, use the full dataset date range. Do not silently filter to a date range you guessed at.

2. Your summary and key_findings text must accurately describe ONLY the rules and filters your code actually implemented. Do NOT claim a washout was applied if your code does not contain a washout filter. Do NOT claim a study period was used if no date filter was applied. If a business rule was not implemented, either implement it or state explicitly in the summary which rules were skipped and why.

3. State in the summary which date range was actually analyzed, even if the full dataset range was used.

IMPORTANT:
- `result_df`, `summary`, and `key_findings` MUST all be created by your code.
- Use only schema columns that actually exist, unless you create a new column first.
- Ensure your `code` string is valid Python.
"""


def _build_repair_prompt(error_text: str, df: pd.DataFrame) -> str:
    available_columns = ", ".join(df.columns.tolist())
    extra_guidance = ""
    if "KeyError" in error_text:
        extra_guidance = (
            "- A KeyError often means you referenced a column on the wrong DataFrame after a "
            "merge, groupby, value_counts, reset_index, or rename.\n"
            "- Inspect the exact DataFrame being indexed at the failing line. Do not assume a "
            "raw dataset column still exists after transformations.\n"
            "- If you created a derived column on `df_a` and then merged into `df_b`, that "
            "derived column is only available on `df_b` if you explicitly carried it over.\n"
            "- Before `groupby(...).agg(...)`, confirm every referenced aggregation column exists "
            "on that exact DataFrame. Do not aggregate `time_on_humira_before_switch` on a frame "
            "where you only created it on a different parent frame.\n"
            "- After groupby/join operations, identifiers such as `patient_id` may be the index "
            "instead of a normal column. Use `.reset_index()` if you need to reference them as "
            "columns.\n"
            "- If you created a filtered DataFrame directly from `df`, it already retains columns "
            "such as `payer_type` unless you explicitly dropped them. Do not merge those columns "
            "back onto the same DataFrame.\n"
            "- Concrete example: if `df_eligible` came from `df[df['drug_name'] == index_drug]`, "
            "do NOT merge `df[['patient_id', 'payer_type']]` back onto `df_eligible`. Use the "
            "existing `payer_type` column already on `df_eligible`.\n"
            "- If you merge two DataFrames that both contain the same column, pandas may rename "
            "them with suffixes like `_x` and `_y`. Use the real post-merge names, or avoid the "
            "redundant merge entirely.\n"
            "- If a DataFrame already contains a needed field such as `payer_type`, do not merge "
            "another copy of that same field unless you intentionally handle suffixes.\n"
        )
    return (
        "The code you generated failed during execution.\n\n"
        f"Execution error:\n{error_text}\n\n"
        "Return the full corrected structured response.\n"
        "Constraints:\n"
        f"- Available dataset columns are exactly: {available_columns}\n"
        "- Do not reference any column outside that list unless you create it earlier in the script.\n"
        "- If a missing derived column was referenced, explicitly create it before use.\n"
        f"{extra_guidance}"
        "- Keep the response in the same JSON schema with a full `code` string.\n"
    )


def _extract_text_parts(contents: list[types.Content]) -> list[str]:
    messages: list[str] = []
    for content in contents:
        role = getattr(content, "role", "unknown")
        text_parts: list[str] = []
        for part in getattr(content, "parts", []) or []:
            text_value = getattr(part, "text", None)
            if text_value:
                text_parts.append(text_value)
        if text_parts:
            messages.append(f"[{role}]\n" + "\n\n".join(text_parts))
    return messages


async def run_analysis(
    session_id: str,
    analysis_type: str,
    analysis_name: str,
    dataset_name: str | None,
    user_question: str,
    business_rules: list[BusinessRule],
) -> AnalyzeResponse:
    """
    Run the pipeline with repair retries on code error:
    1. Load dataset and get schema
    2. Ask Gemini for a full pandas script
    3. Execute in the sandbox
    4. On failure, retry with repair context
    5. Return the result payload
    """
    execution_log: list[str] = []
    resolved_dataset_name = resolve_dataset_name(dataset_name)

    timestamp_id = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    run_dir_name = timestamp_id

    execution_log.append(f"Loading dataset: {resolved_dataset_name}")
    df = load_dataset(resolved_dataset_name)
    schema_summary = get_schema_summary(df)
    execution_log.append(f"Dataset loaded: {len(df):,} rows")
    source_patient_id_column = next(
        (
            col
            for col in df.columns
            if col.lower() in {"patient_id", "patientid", "member_id", "person_id"}
        ),
        None,
    )
    source_total_patients = (
        int(df[source_patient_id_column].nunique()) if source_patient_id_column else None
    )

    sandbox = Sandbox(session_id=run_dir_name, output_dir=OUTPUTS_DIR)
    sandbox.load_dataframe(df)
    execution_log.append(f"Sandbox initialized in folder: {run_dir_name}")
    prompts_dir = os.path.join(sandbox.session_dir, "prompts")

    system_prompt = _build_system_prompt(
        user_question=user_question,
        business_rules=business_rules,
        schema_summary=schema_summary,
        analysis_type=analysis_type,
        analysis_name=analysis_name,
    )
    _write_text_file(os.path.join(prompts_dir, "system_prompt.txt"), system_prompt)

    contents: list[types.Content] = [
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=f"Please write the code to answer: {user_question}")],
        )
    ]
    _write_text_file(
        os.path.join(prompts_dir, "attempt_1_user_prompt.txt"),
        _extract_text_parts(contents)[-1],
    )

    final_summary = ""
    final_key_findings: list[str] = []
    code_succeeded = False
    result = None

    for attempt in range(MAX_ITERATIONS):
        execution_log.append(f"Attempt {attempt + 1}: Generating analysis code...")
        prompt_snapshot = [
            "=== SYSTEM PROMPT ===",
            system_prompt,
            "",
            "=== CONTENTS SENT TO MODEL ===",
            "",
            "\n\n".join(_extract_text_parts(contents)),
        ]
        _write_text_file(
            os.path.join(prompts_dir, f"attempt_{attempt + 1}_full_prompt.txt"),
            "\n".join(prompt_snapshot),
        )
        try:
            response = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    response_mime_type="application/json",
                    response_schema=AgentResponse,
                    temperature=0.2 if attempt == 0 else 0.1,
                ),
            )

            agent_out = response.parsed
            if not agent_out:
                raise ValueError("Gemini failed to return a structured response.")

            response_file_path = os.path.join(
                sandbox.session_dir, f"gemini_response_att{attempt + 1}.json"
            )
            with open(response_file_path, "w", encoding="utf-8") as file_handle:
                file_handle.write(json.dumps(agent_out.model_dump(), indent=2))

            code_to_run = agent_out.code
            contents.append(response.candidates[0].content)

            execution_log.append(f"Executing code (snippet: {code_to_run[:100]}...)")
            result = sandbox.execute(code_to_run, timeout=SANDBOX_TIMEOUT)

            if result.error:
                execution_log.append(f"Execution error: {result.error}")
                if attempt < MAX_ITERATIONS - 1:
                    execution_log.append("Retrying with error context...")
                    repair_prompt = _build_repair_prompt(result.error, df)
                    _write_text_file(
                        os.path.join(prompts_dir, f"attempt_{attempt + 2}_user_prompt.txt"),
                        f"[user]\n{repair_prompt}",
                    )
                    contents.append(
                        types.Content(
                            role="user",
                            parts=[types.Part.from_text(text=repair_prompt)],
                        )
                    )
                    continue

                final_summary = (
                    f"Analysis failed: the agent's code produced errors after {MAX_ITERATIONS} attempts. "
                    f"Last error: {result.error}. See execution log for details."
                )
                final_key_findings = [
                    "Analysis did not complete successfully - see execution log."
                ]
                break

            execution_log.append("Code executed successfully.")
            if result.stdout:
                execution_log.append(f"Output: {result.stdout[:200]}")
            code_succeeded = True
            break

        except Exception as exc:
            execution_log.append(f"Generation error: {exc}")
            if attempt < MAX_ITERATIONS - 1:
                execution_log.append("Retrying after generation failure...")
                continue

            return AnalyzeResponse(
                session_id=session_id,
                summary=f"Analysis failed: {exc}",
                key_findings=["Error occurred during code generation."],
                result_table={"columns": [], "rows": []},
                result_overview=ResultOverview(
                    dataset_name=resolved_dataset_name,
                    total_rows=0,
                    total_columns=0,
                    source_total_patients=source_total_patients,
                    columns=[],
                ),
                result_table_url="",
                charts=[],
                rules_applied=[],
                execution_log=execution_log,
            )

    if code_succeeded:
        outputs = sandbox.get_output_variables()
        final_summary = outputs["summary"] or "Analysis completed but no summary was generated."
        final_key_findings = outputs["key_findings"] or ["No findings were generated."]

    result_csv_filename = sandbox.save_result_csv()
    result_table_url = (
        f"/outputs/{run_dir_name}/{result_csv_filename}" if result_csv_filename else ""
    )

    result_table = {"columns": [], "rows": []}
    result_df = sandbox.get_result_df()
    patient_id_column = None
    total_patients = None

    if result_df is not None:
        result_table["columns"] = list(result_df.columns)
        patient_id_column = next(
            (
                col
                for col in result_df.columns
                if col.lower() in {"patient_id", "patientid", "member_id", "person_id"}
            ),
            None,
        )
        if patient_id_column:
            total_patients = int(result_df[patient_id_column].nunique())

        rows = []
        for _, row in result_df.head(100).iterrows():
            converted_row = []
            for value in row:
                if pd.isna(value):
                    converted_row.append(None)
                elif hasattr(value, "item"):
                    converted_row.append(value.item())
                elif hasattr(value, "isoformat"):
                    converted_row.append(value.isoformat())
                else:
                    converted_row.append(value)
            rows.append(converted_row)
        result_table["rows"] = rows

    charts: list[ChartArtifact] = []
    if result is not None and result.figures_saved:
        for index, fig_file in enumerate(result.figures_saved):
            charts.append(
                ChartArtifact(
                    title=f"Chart {index + 1}",
                    description="Analysis Visualization",
                    url=f"/outputs/{run_dir_name}/{fig_file}",
                )
            )

    execution_log.append("Analysis complete.")

    return AnalyzeResponse(
        session_id=session_id,
        summary=final_summary,
        key_findings=final_key_findings,
        result_table=result_table,
        result_overview=ResultOverview(
            dataset_name=resolved_dataset_name,
            total_rows=len(result_df) if result_df is not None else 0,
            total_columns=len(result_df.columns) if result_df is not None else 0,
            total_patients=total_patients,
            source_total_patients=source_total_patients,
            patient_id_column=patient_id_column,
            columns=[
                ColumnInfo(name=column, dtype=str(result_df[column].dtype))
                for column in result_df.columns
            ]
            if result_df is not None
            else [],
        ),
        result_table_url=result_table_url,
        charts=charts,
        rules_applied=[rule for rule in business_rules if rule.enabled],
        execution_log=execution_log,
    )
