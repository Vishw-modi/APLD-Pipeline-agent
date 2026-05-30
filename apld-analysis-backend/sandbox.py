"""
Sandboxed code execution for the Gemini agent.

SECURITY NOTE: This is MVP-grade isolation using a restricted exec() with a
safe __builtins__ dict. It is NOT production-grade. For production use, isolate
code execution in Docker containers, gVisor, E2B, or a separate process with
seccomp. This sandbox is adequate for an internal IT team demo where the only
"user" is the Gemini model generating pandas code.
"""

import io
import os
import sys
import math
import datetime
import threading
import traceback
import contextlib
from typing import Optional

import pandas as pd
import numpy as np
import matplotlib
matplotlib.use("Agg")  # Non-interactive backend — no GUI windows
import matplotlib.pyplot as plt


# Modules that are explicitly BLOCKED from being imported inside the sandbox
_BLOCKED_MODULES = frozenset({
    "os", "sys", "subprocess", "socket", "shutil", "importlib",
    "ctypes", "multiprocessing", "signal", "pathlib", "tempfile",
    "http", "urllib", "requests", "ftplib", "smtplib", "webbrowser",
})


def _safe_import(name, *args, **kwargs):
    """
    Replacement for __import__ that blocks dangerous modules.
    """
    top_level = name.split(".")[0]
    if top_level in _BLOCKED_MODULES:
        raise ImportError(f"Import of '{name}' is not allowed in the sandbox.")
    return __builtins__["__import__"](name, *args, **kwargs) if isinstance(__builtins__, dict) else __import__(name, *args, **kwargs)


def _build_safe_builtins() -> dict:
    """
    Build a restricted __builtins__ dict.
    Keeps safe built-in functions (print, range, len, etc.) but replaces
    __import__ with our gated version and removes open/exec/eval/compile.
    """
    import builtins as _b

    safe = {}
    # Allowlist of safe built-in names
    _ALLOWED = [
        "abs", "all", "any", "bool", "bytes", "callable", "chr", "complex",
        "dict", "dir", "divmod", "enumerate", "filter", "float", "format",
        "frozenset", "getattr", "hasattr", "hash", "hex", "id", "int",
        "isinstance", "issubclass", "iter", "len", "list", "map", "max",
        "min", "next", "object", "oct", "ord", "pow", "print", "property",
        "range", "repr", "reversed", "round", "set", "slice", "sorted",
        "staticmethod", "str", "sum", "super", "tuple", "type", "vars", "zip",
        "True", "False", "None",
        "ValueError", "TypeError", "KeyError", "IndexError", "AttributeError",
        "RuntimeError", "StopIteration", "ZeroDivisionError", "Exception",
        "ArithmeticError", "LookupError", "OverflowError", "NotImplementedError",
    ]
    for name in _ALLOWED:
        obj = getattr(_b, name, None)
        if obj is not None:
            safe[name] = obj

    # Provide our gated import
    safe["__import__"] = _safe_import

    return safe


class SandboxResult:
    """Result of a sandbox code execution."""
    def __init__(
        self,
        stdout: str = "",
        stderr: str = "",
        result: Optional[str] = None,
        figures_saved: Optional[list[str]] = None,
        error: Optional[str] = None,
    ):
        self.stdout = stdout
        self.stderr = stderr
        self.result = result
        self.figures_saved = figures_saved or []
        self.error = error

    def to_dict(self) -> dict:
        return {
            "stdout": self.stdout,
            "stderr": self.stderr,
            "result": self.result,
            "figures_saved": self.figures_saved,
            "error": self.error,
        }


class Sandbox:
    """
    Restricted code execution environment for pandas/numpy/matplotlib.
    """

    def __init__(self, session_id: str, output_dir: str = "./outputs"):
        self.session_id = session_id
        self.session_dir = os.path.join(output_dir, session_id)
        os.makedirs(self.session_dir, exist_ok=True)

        self._chart_counter = 0

        # Build the execution namespace
        self._namespace: dict = {
            "__builtins__": _build_safe_builtins(),
            "pd": pd,
            "np": np,
            "plt": plt,
            "datetime": datetime,
            "math": math,
        }

    def load_dataframe(self, df: pd.DataFrame) -> None:
        """Inject a DataFrame into the sandbox namespace as 'df'."""
        self._namespace["df"] = df.copy()

    def execute(self, code: str, timeout: int = 30) -> SandboxResult:
        """
        Execute Python code in the sandbox namespace.

        - Captures stdout/stderr
        - Auto-saves any new matplotlib figures as chart_N.png
        - Enforces a timeout using threading (Windows-compatible)
        - Returns a SandboxResult with output, figures, and errors
        """
        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        result: Optional[str] = None
        error: Optional[str] = None
        figures_saved: list[str] = []

        # Track existing figures before execution
        figs_before = set(plt.get_fignums())

        # Container for the execution thread result
        exec_error = {"exception": None, "traceback": None}

        def _run():
            try:
                with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
                    exec(code, self._namespace)
            except Exception as e:
                exec_error["exception"] = e
                exec_error["traceback"] = traceback.format_exc()

        # Run in a thread with timeout
        thread = threading.Thread(target=_run, daemon=True)
        thread.start()
        thread.join(timeout=timeout)

        if thread.is_alive():
            # Timeout — we can't forcefully kill the thread in Python,
            # but we can report the timeout and move on.
            error = f"Code execution timed out after {timeout} seconds."
            return SandboxResult(
                stdout=stdout_buf.getvalue()[:2000],
                stderr=stderr_buf.getvalue()[:2000],
                error=error,
            )

        if exec_error["exception"] is not None:
            error = exec_error["traceback"] or (
                f"{type(exec_error['exception']).__name__}: {exec_error['exception']}"
            )

        # Capture any new matplotlib figures
        figs_after = set(plt.get_fignums())
        new_figs = figs_after - figs_before
        for fig_num in sorted(new_figs):
            self._chart_counter += 1
            filename = f"chart_{self._chart_counter}.png"
            filepath = os.path.join(self.session_dir, filename)
            fig = plt.figure(fig_num)
            fig.savefig(filepath, dpi=150, bbox_inches="tight", facecolor="white")
            figures_saved.append(filename)

        # Close all figures to free memory between executions
        plt.close("all")

        # Try to capture a result string if the code left a 'result_df' in namespace
        if "result_df" in self._namespace:
            try:
                rdf = self._namespace["result_df"]
                if isinstance(rdf, pd.DataFrame):
                    result = f"result_df: {len(rdf)} rows x {len(rdf.columns)} cols. Columns: {list(rdf.columns)}"
                else:
                    result = str(rdf)[:500]
            except Exception:
                pass

        return SandboxResult(
            stdout=stdout_buf.getvalue()[:5000],
            stderr=stderr_buf.getvalue()[:2000],
            result=result,
            figures_saved=figures_saved,
            error=error,
        )

    def get_result_df(self) -> Optional[pd.DataFrame]:
        """Retrieve the result_df from the sandbox namespace, if it exists."""
        rdf = self._namespace.get("result_df")
        if isinstance(rdf, pd.DataFrame):
            return rdf
        return None

    def get_output_variables(self) -> dict:
        """Retrieve summary and key_findings from the sandbox namespace after execution."""
        summary = self._namespace.get("summary", "")
        key_findings = self._namespace.get("key_findings", [])
        if not isinstance(summary, str):
            summary = str(summary)
        if not isinstance(key_findings, list):
            key_findings = [str(key_findings)]
        return {"summary": summary, "key_findings": key_findings}

    def save_result_csv(self) -> Optional[str]:
        """Save result_df to a CSV in the session output directory. Returns the filename."""
        rdf = self.get_result_df()
        if rdf is None:
            return None
        filename = "result.csv"
        filepath = os.path.join(self.session_dir, filename)
        rdf.to_csv(filepath, index=False)
        return filename
