# APLD Analysis Backend

Python FastAPI backend that executes data analyses using a Gemini-powered agent with sandboxed pandas code execution.

## Setup

```bash
cd apld-analysis-backend
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # macOS/Linux
pip install -r requirements.txt
```

## Configuration

Copy `.env.example` to `.env` and set your Gemini API key:

```
GEMINI_API_KEY=your_real_key
GEMINI_MODEL=gemini-2.5-flash
```

## Data

Drop your 3 CSV files into `data/`:
- `apld_claims_2022_2024.csv`
- `apld_psoriasis_cohort.csv`
- `apld_oncology_cohort.csv`

## Run

```bash
uvicorn main:app --port 5000 --reload
```

API docs: http://localhost:5000/docs

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/analyze` | Run an analysis with the Gemini agent |
| `GET`  | `/api/datasets` | List available datasets with metadata |
| `GET`  | `/api/health` | Health check |
| `GET`  | `/outputs/{session_id}/{filename}` | Download charts/CSVs |

## Security Note

The code execution sandbox uses a restricted `exec()` with a safe `__builtins__` dict. This is **MVP-grade isolation** suitable for internal demos. For production, use Docker, gVisor, or E2B.
