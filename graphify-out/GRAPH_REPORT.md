# Graph Report - Agentic AI Demo  (2026-05-17)

## Corpus Check
- 48 files · ~23,155 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 261 nodes · 309 edges · 27 communities (16 shown, 11 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 14 edges (avg confidence: 0.71)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]
- [[_COMMUNITY_Community 13|Community 13]]
- [[_COMMUNITY_Community 14|Community 14]]
- [[_COMMUNITY_Community 15|Community 15]]
- [[_COMMUNITY_Community 16|Community 16]]
- [[_COMMUNITY_Community 17|Community 17]]
- [[_COMMUNITY_Community 18|Community 18]]
- [[_COMMUNITY_Community 19|Community 19]]
- [[_COMMUNITY_Community 20|Community 20]]
- [[_COMMUNITY_Community 21|Community 21]]
- [[_COMMUNITY_Community 22|Community 22]]
- [[_COMMUNITY_Community 23|Community 23]]
- [[_COMMUNITY_Community 24|Community 24]]

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 16 edges
2. `Sandbox` - 10 edges
3. `run_analysis()` - 8 edges
4. `get_dataset_info()` - 7 edges
5. `APLD Analysis Backend` - 7 edges
6. `AgentResponse` - 6 edges
7. `BusinessRule` - 6 edges
8. `SandboxResult` - 5 edges
9. `scripts` - 5 edges
10. `load_dataset()` - 4 edges

## Surprising Connections (you probably didn't know these)
- `AgentResponse` --uses--> `Sandbox`  [INFERRED]
  apld-analysis-backend/agent.py → apld-analysis-backend/sandbox.py
- `run_analysis()` --calls--> `Sandbox`  [INFERRED]
  apld-analysis-backend/agent.py → apld-analysis-backend/sandbox.py
- `AgentResponse` --uses--> `BusinessRule`  [INFERRED]
  apld-analysis-backend/agent.py → apld-analysis-backend/models.py
- `AgentResponse` --uses--> `ChartArtifact`  [INFERRED]
  apld-analysis-backend/agent.py → apld-analysis-backend/models.py
- `AgentResponse` --uses--> `AnalyzeResponse`  [INFERRED]
  apld-analysis-backend/agent.py → apld-analysis-backend/models.py

## Communities (27 total, 11 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.07
Nodes (22): iconMap, Props, Props, Props, Props, Props, Props, analysisTypes (+14 more)

### Community 1 - "Community 1"
Cohesion: 0.09
Nodes (30): AgentResponse, _build_system_prompt(), Gemini agent loop with function-calling for the APLD Analysis Backend.  Uses a m, Run the simplified pipeline with a single retry on code error:     1. Load datas, Build the system prompt for single-shot generation., run_analysis(), get_dataset_info(), get_schema_summary() (+22 more)

### Community 2 - "Community 2"
Cohesion: 0.08
Nodes (24): dependencies, framer-motion, lucide-react, next, react, react-dom, recharts, devDependencies (+16 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (15): _build_safe_builtins(), Sandboxed code execution for the Gemini agent.  SECURITY NOTE: This is MVP-grade, Restricted code execution environment for pandas/numpy/matplotlib., Inject a DataFrame into the sandbox namespace as 'df'., Execute Python code in the sandbox namespace.          - Captures stdout/stderr, Retrieve the result_df from the sandbox namespace, if it exists., Retrieve summary and key_findings from the sandbox namespace after execution., Save result_df to a CSV in the session output directory. Returns the filename. (+7 more)

### Community 4 - "Community 4"
Cohesion: 0.1
Nodes (19): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+11 more)

### Community 5 - "Community 5"
Cohesion: 0.17
Nodes (15): ai, createChat(), sendMessage(), app, { reply, rules }, session, ANALYSIS_KNOWLEDGE_BASE, getAnalysisKnowledgeBase() (+7 more)

### Community 6 - "Community 6"
Cohesion: 0.12
Nodes (15): author, dependencies, cors, dotenv, express, @google/genai, description, keywords (+7 more)

### Community 7 - "Community 7"
Cohesion: 0.18
Nodes (10): APLD Analysis Backend, code:bash (cd apld-analysis-backend), code:block2 (GEMINI_API_KEY=your_real_key), code:bash (uvicorn main:app --port 5000 --reload), Configuration, Data, Endpoints, Run (+2 more)

### Community 8 - "Community 8"
Cohesion: 0.32
Nodes (5): formatCell(), isCountColumn(), isRateColumn(), Props, AIAnalysisResult

### Community 9 - "Community 9"
Cohesion: 0.25
Nodes (5): Props, COLORS, defaultDummyResult, dummyResultsByType, AnalysisResult

### Community 11 - "Community 11"
Cohesion: 0.33
Nodes (5): APLD-Agent, code:bash (npm run dev), Deploy on Vercel, Getting Started, Learn More

### Community 12 - "Community 12"
Cohesion: 0.5
Nodes (3): code, key_findings, summary

### Community 13 - "Community 13"
Cohesion: 0.5
Nodes (3): code, key_findings, summary

### Community 14 - "Community 14"
Cohesion: 0.5
Nodes (3): code, key_findings, summary

## Knowledge Gaps
- **109 isolated node(s):** `code`, `summary`, `key_findings`, `code`, `summary` (+104 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Sandbox` connect `Community 3` to `Community 1`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Why does `run_analysis()` connect `Community 1` to `Community 3`?**
  _High betweenness centrality (0.035) - this node is a cross-community bridge._
- **Why does `type` connect `Community 3` to `Community 6`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `Sandbox` (e.g. with `AgentResponse` and `run_analysis()`) actually correct?**
  _`Sandbox` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Are the 5 inferred relationships involving `run_analysis()` (e.g. with `load_dataset()` and `get_schema_summary()`) actually correct?**
  _`run_analysis()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Gemini agent loop with function-calling for the APLD Analysis Backend.  Uses a m`, `Build the system prompt for single-shot generation.`, `Run the simplified pipeline with a single retry on code error:     1. Load datas` to the rest of the system?**
  _132 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.07 - nodes in this community are weakly interconnected._