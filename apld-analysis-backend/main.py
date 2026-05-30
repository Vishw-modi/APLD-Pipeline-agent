"""
FastAPI application for the APLD Analysis Backend.
Receives finalized business rules + user question, runs a Gemini agent
to analyze the data, and returns structured results.
"""

import os
import logging
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv

from models import AnalyzeRequest, AnalyzeResponse, DatasetInfo
from datasets import list_datasets, get_dataset_info
from agent import run_analysis

load_dotenv()

# ── Logging ───────────────────────────────────────────────────────────────────

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

# ── App Setup ─────────────────────────────────────────────────────────────────

OUTPUTS_DIR = os.getenv("OUTPUTS_DIR", "./outputs")
PORT = int(os.getenv("PORT", "5000"))

# Ensure outputs directory exists
os.makedirs(OUTPUTS_DIR, exist_ok=True)

app = FastAPI(
    title="APLD Analysis Backend",
    description="Gemini-powered data analysis agent for pharma claims data",
    version="1.0.0",
)

# CORS — allow localhost origins for development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve output files (charts, CSVs)
app.mount("/outputs", StaticFiles(directory=OUTPUTS_DIR), name="outputs")


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/api/health")
async def health_check():
    return {
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/datasets", response_model=list[DatasetInfo])
async def get_datasets():
    """Return metadata for all available datasets."""
    try:
        return list_datasets()
    except Exception as e:
        logger.error(f"Error listing datasets: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/datasets/{name}", response_model=DatasetInfo)
async def get_single_dataset(name: str):
    """Return metadata for a specific dataset."""
    try:
        return get_dataset_info(name)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Dataset '{name}' not found")
    except Exception as e:
        logger.error(f"Error loading dataset {name}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/analyze", response_model=AnalyzeResponse)
async def analyze(request: AnalyzeRequest):
    """
    Run a Gemini-powered analysis on a dataset.

    Receives the user's question, finalized business rules, and dataset name.
    The agent writes and executes pandas code in a sandbox, producing a result
    table, charts, narrative summary, and key findings.
    """
    logger.info(
        f"Analysis request: session={request.session_id}, "
        f"type={request.analysis_type}, dataset={request.dataset_name}, "
        f"question='{request.user_question[:80]}...'"
    )

    try:
        result = await run_analysis(
            session_id=request.session_id,
            analysis_type=request.analysis_type,
            analysis_name=request.analysis_name,
            dataset_name=request.dataset_name,
            user_question=request.user_question,
            business_rules=request.business_rules,
        )
        logger.info(
            f"Analysis complete: session={request.session_id}, "
            f"charts={len(result.charts)}, "
            f"rows={len(result.result_table.get('rows', []))}"
        )
        return result

    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Analysis failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")


# ── Entry point ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    logger.info(f"Starting APLD Analysis Backend on port {PORT}")
    uvicorn.run("main:app", host="0.0.0.0", port=PORT, reload=True)
