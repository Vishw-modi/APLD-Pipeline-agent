"use client";

import { useState, useCallback, use, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Loader2,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { analysisTypes } from "@/data/analysisTypes";
import { ChatMessage, BusinessRule, AIAnalysisResult } from "@/types";
import ChatInterface from "@/components/ChatInterface";
import BusinessRulesTable from "@/components/BusinessRulesTable";
import BusinessRulesViewer from "@/components/BusinessRulesViewer";
import ConfirmationModal from "@/components/ConfirmationModal";
import AIResultsDashboard from "@/components/AIResultsDashboard";

const API_BASE = "http://localhost:4000";
const PYTHON_API_BASE = "http://localhost:5000";

interface PageProps {
  params: Promise<{ type: string }>;
}

type StepStatus = "pending" | "active" | "running" | "completed";

interface StepResultEntry {
  category: string;
  result: AIAnalysisResult;
}

function normalizeCategory(value?: string) {
  return (value || "General").trim().toLowerCase();
}

function toDisplayCategory(value: string) {
  return value
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function uniqueCategories(categories: string[]) {
  return Array.from(new Set(categories.filter(Boolean)));
}

function inferFlowCategories(prompt: string, analysisType: string, analysisName: string) {
  const text = `${prompt} ${analysisType} ${analysisName}`.toLowerCase();
  const categories = ["Cohort"];

  if (/switch|actual switch|brand switch|therapy switch/.test(text)) {
    categories.push("Actual Switch");
  }
  if (/adherence|pdc|mpr|compliance/.test(text)) {
    categories.push("Adherence");
  }
  if (/persist|discontinuation|survival/.test(text)) {
    categories.push("Persistence");
  }
  if (/line of therapy|lot|sequence|regimen/.test(text)) {
    categories.push("Line Of Therapy");
  }
  if (/market|sizing|population/.test(text)) {
    categories.push("Market Sizing");
  }
  if (categories.length === 1 && analysisType !== "cohort-builder") {
    categories.push(analysisName.replace(/^Exploratory Bot\s*\((.*)\)$/, "$1"));
  }

  return uniqueCategories(categories);
}

function inferRuleCategory(rule: BusinessRule, orderedCategories: string[]) {
  if (rule.category?.trim()) {
    return rule.category.trim();
  }

  const text = `${rule.parameter} ${rule.description} ${rule.value}`.toLowerCase();
  if (/switch|washout|drug a|drug b|gap|source drug|target drug/.test(text)) {
    return orderedCategories.find((item) => normalizeCategory(item) === "actual switch") || "Actual Switch";
  }
  if (/adherence|pdc|mpr|compliance/.test(text)) {
    return orderedCategories.find((item) => normalizeCategory(item) === "adherence") || "Adherence";
  }
  if (/persist|discontinuation|follow-up/.test(text)) {
    return orderedCategories.find((item) => normalizeCategory(item) === "persistence") || "Persistence";
  }
  if (/line|lot|sequence|regimen/.test(text)) {
    return orderedCategories.find((item) => normalizeCategory(item) === "line of therapy") || "Line Of Therapy";
  }
  return orderedCategories[0] || "Cohort";
}

function applyCategories(rules: BusinessRule[], orderedCategories: string[]) {
  return rules.map((rule) => ({
    ...rule,
    category: inferRuleCategory(rule, orderedCategories),
  }));
}

export default function AnalysisWorkspace({ params }: PageProps) {
  const { type } = use(params);
  const searchParams = useSearchParams();
  const datasetName = searchParams.get("datasetName") || "Unknown Dataset";

  const analysisType = analysisTypes.find((item) => item.id === type);
  const analysisName = analysisType?.name || "Analysis";

  const [sessionId] = useState(() => crypto.randomUUID());
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: crypto.randomUUID(),
      role: "bot",
      content: `You are in the staged analysis workspace for **${analysisName}**. Describe the full requirement in one prompt. I will keep the rule generation AI-driven, group rules by analysis bucket, and run the downstream analysis screens as a UI prototype.`,
      timestamp: new Date(),
    },
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const [userPrompt, setUserPrompt] = useState("");
  const [rules, setRules] = useState<BusinessRule[]>([]);
  const [additionalInfo, setAdditionalInfo] = useState("");
  const [flowCategories, setFlowCategories] = useState<string[]>(["Cohort"]);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [runningStep, setRunningStep] = useState<string | null>(null);
  const [completedSteps, setCompletedSteps] = useState<string[]>([]);
  const [stepResults, setStepResults] = useState<StepResultEntry[]>([]);
  const [currentResult, setCurrentResult] = useState<{
    title: string;
    summary: string;
    highlights: string[];
    columns: string[];
    rows: string[][];
  } | null>(null);
  const [currentAIResult, setCurrentAIResult] = useState<AIAnalysisResult | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const currentCategory = flowCategories[currentStepIndex] || "Cohort";
  const hasGeneratedRules = rules.length > 0;

  const addMessage = useCallback((role: "user" | "bot", content: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}-${Math.random()}`,
        role,
        content,
        timestamp: new Date(),
      },
    ]);
  }, []);

  const currentStepRules = useMemo(() => {
    return rules.filter(
      (rule) => normalizeCategory(rule.category) === normalizeCategory(currentCategory)
    );
  }, [rules, currentCategory]);

  const rulesForCurrentRun = useMemo(() => {
    const activeStages = new Set(
      flowCategories.slice(0, currentStepIndex + 1).map(normalizeCategory)
    );
    return rules.filter(
      (rule) => rule.enabled && activeStages.has(normalizeCategory(rule.category))
    );
  }, [rules, flowCategories, currentStepIndex]);

  const visibleResultCategories = useMemo(() => {
    return flowCategories.filter((category) => {
      const hasStoredResult = stepResults.some(
        (entry) => normalizeCategory(entry.category) === normalizeCategory(category)
      );
      return (
        hasStoredResult ||
        completedSteps.includes(category) ||
        runningStep === category
      );
    });
  }, [flowCategories, stepResults, completedSteps, runningStep]);

  const currentStepStatus = useCallback(
    (category: string): StepStatus => {
      if (completedSteps.includes(category)) return "completed";
      if (runningStep === category) return "running";
      if (currentCategory === category) return "active";
      return "pending";
    },
    [completedSteps, currentCategory, runningStep]
  );

  const mergeCurrentStepRules = useCallback(
    (updatedRules: BusinessRule[]) => {
      const normalizedCurrent = normalizeCategory(currentCategory);
      const preserved = rules.filter(
        (rule) => normalizeCategory(rule.category) !== normalizedCurrent
      );
      setRules([
        ...preserved,
        ...updatedRules.map((rule) => ({
          ...rule,
          category: currentCategory,
        })),
      ]);
    },
    [rules, currentCategory]
  );

  const upsertStepResult = useCallback((category: string, result: AIAnalysisResult) => {
    setStepResults((prev) => {
      const normalizedCategory = normalizeCategory(category);
      const remaining = prev.filter(
        (entry) => normalizeCategory(entry.category) !== normalizedCategory
      );

      return [...remaining, { category, result }];
    });
  }, []);

  const handleAllRulesChange = useCallback(
    (updatedRules: BusinessRule[]) => {
      setRules(applyCategories(updatedRules, flowCategories));
    },
    [flowCategories]
  );

  const sendToChat = useCallback(
    async (message: string) => {
      setIsTyping(true);
      setAnalysisError(null);

      try {
        const res = await fetch(`${API_BASE}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            message,
            analysisType: type,
            analysisName,
            datasetName,
          }),
        });

        if (!res.ok) {
          throw new Error(`API error: ${res.status}`);
        }

        const data = await res.json();
        addMessage("bot", data.reply);

        if (data.rules?.length) {
          const categories = inferFlowCategories(message, type, analysisName);
          setFlowCategories(categories);
          setCurrentStepIndex(0);
          setCompletedSteps([]);
          setStepResults([]);
          setCurrentResult(null);
          setCurrentAIResult(null);
          setRules(applyCategories(data.rules, categories));
        }
      } catch (error) {
        console.error("Chat API error:", error);
        setAnalysisError("Could not connect to the AI rules service on port 4000.");
        addMessage(
          "bot",
          "I could not reach the AI rules service. Start the backend on port 4000 to generate the segregated business rules."
        );
      } finally {
        setIsTyping(false);
      }
    },
    [sessionId, type, analysisName, datasetName, addMessage]
  );

  const sendToRefine = useCallback(
    async (message: string) => {
      setIsTyping(true);
      setAnalysisError(null);

      try {
        const res = await fetch(`${API_BASE}/api/refine`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            message: `[Current analysis bucket: ${currentCategory}] ${message}`,
            currentRules: rules,
          }),
        });

        if (!res.ok) {
          throw new Error(`API error: ${res.status}`);
        }

        const data = await res.json();
        addMessage("bot", data.reply);

        if (data.rules?.length) {
          setRules(applyCategories(data.rules, flowCategories));
        }
      } catch (error) {
        console.error("Refine API error:", error);
        setAnalysisError("Could not refine rules through the AI service.");
        addMessage(
          "bot",
          `I could not update the rules through AI. You can still edit the **${currentCategory}** rules manually on the right.`
        );
      } finally {
        setIsTyping(false);
      }
    },
    [sessionId, currentCategory, rules, flowCategories, addMessage]
  );

  const handleChatSend = (content: string) => {
    addMessage("user", content);

    if (!hasGeneratedRules) {
      setUserPrompt(content);
      sendToChat(content);
      return;
    }

    sendToRefine(content);
  };

  const handleRunAnalysis = async () => {
    setShowConfirmModal(false);
    setCurrentAIResult(null);
    setCurrentResult(null);
    setRunningStep(currentCategory);
    setAnalysisError(null);

    try {
      const res = await fetch(`${PYTHON_API_BASE}/api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          analysis_type: type,
          analysis_name: `${analysisName} - ${currentCategory}`,
          dataset_name: datasetName,
          user_question: `${userPrompt}\n\nCurrent analysis bucket: ${currentCategory}\nAdditional context: ${additionalInfo || "None provided."}`,
          business_rules: rulesForCurrentRun,
        }),
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText || `API error: ${res.status}`);
      }

      const data: AIAnalysisResult = await res.json();
      setRunningStep(null);
      upsertStepResult(currentCategory, data);
      setCurrentAIResult(data);
    } catch (error) {
      console.error("Analyze API error:", error);
      setRunningStep(null);
      setAnalysisError("Could not run the FastAPI analysis service on port 5000.");
      addMessage(
        "bot",
        `I could not run the backend analysis for **${currentCategory}**. Start the FastAPI service on port 5000 and try again.`
      );
    }
  };

  const handleApproveAndContinue = () => {
    if (!completedSteps.includes(currentCategory)) {
      setCompletedSteps((prev) => [...prev, currentCategory]);
    }

    const isLast = currentStepIndex === flowCategories.length - 1;
    if (isLast) {
      setCurrentResult({
        title: "Workflow Complete",
        summary:
          "All analysis buckets have been approved. The workflow now reflects the staged handoff after each AI-generated backend result.",
        highlights: [
          "Cohort stage approved",
          "Downstream analysis stages approved",
          "Rules remained segregated by analysis bucket",
        ],
        columns: ["Stage", "Status"],
        rows: flowCategories.map((category) => [category, "Approved"]),
      });
      setCurrentAIResult(null);
      return;
    }

    setCurrentStepIndex((prev) => prev + 1);
    setCurrentAIResult(null);
  };

  const handleReviseCurrentStage = () => {
    addMessage(
      "bot",
      `Update the **${currentCategory}** rules you want to change, then confirm and run the stage again.`
    );
  };

  return (
    <div className="max-w-[1600px] mx-auto px-6 py-4">
      <div className="flex items-center gap-4 pb-5">
        <Link
          href="/"
          className="flex items-center gap-2 text-sm text-text-secondary hover:text-primary transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>
        <div className="h-4 w-px bg-border" />
        <div>
          <h1 className="text-lg font-semibold text-text-primary">{analysisName}</h1>
          <p className="text-xs text-text-muted">Dataset: {datasetName}</p>
        </div>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="xl:sticky xl:top-4 xl:h-[calc(100vh-6.5rem)]">
          <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden h-full flex flex-col">
            <div className="border-b border-border bg-surface/40 px-5 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold text-text-primary">Analysis Flow</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-text-secondary">
                The flow stays visible throughout the workspace. Approving a stage check-marks it and unlocks the next analysis bucket.
              </p>
            </div>

            <div className="grid grid-cols-3 border-b border-border bg-white px-5 py-4 text-center">
              <div>
                <p className="text-lg font-semibold text-text-primary">{flowCategories.length}</p>
                <p className="text-[11px] uppercase tracking-wide text-text-muted">Stages</p>
              </div>
              <div>
                <p className="text-lg font-semibold text-success">{completedSteps.length}</p>
                <p className="text-[11px] uppercase tracking-wide text-text-muted">Done</p>
              </div>
              <div>
                <p className="text-lg font-semibold text-primary">{currentStepIndex + 1}</p>
                <p className="text-[11px] uppercase tracking-wide text-text-muted">Current</p>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
              <div className="space-y-3">
                {flowCategories.map((category, index) => {
                  const status = currentStepStatus(category);
                  const isCurrent = category === currentCategory;
                  return (
                    <button
                      key={category}
                      onClick={() => setCurrentStepIndex(index)}
                      className={`w-full rounded-xl border px-4 py-3 text-left transition-colors ${
                        isCurrent
                          ? "border-primary bg-primary/5"
                          : "border-border bg-surface/20 hover:bg-surface/50"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="pt-0.5">
                          {status === "completed" ? (
                            <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                          ) : status === "running" ? (
                            <Loader2 className="h-5 w-5 text-primary animate-spin shrink-0" />
                          ) : (
                            <Circle className="h-5 w-5 text-text-muted shrink-0" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-text-primary">
                            {index + 1}. {toDisplayCategory(category)}
                          </p>
                          <p className="mt-1 text-xs text-text-muted">
                            {status === "completed"
                              ? "Completed"
                              : status === "running"
                              ? "Running backend analysis"
                              : isCurrent
                              ? "Current step"
                              : "Waiting"}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-border bg-surface/20 px-5 py-4 text-xs text-text-secondary">
              Remaining steps are always visible here, with their own scroll if the list grows longer than the viewport.
            </div>
          </div>
        </aside>

        <main className="space-y-6 min-w-0">
          <section className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
            <div className="rounded-2xl border border-border bg-white shadow-sm overflow-hidden min-h-[640px] flex flex-col">
              <div className="flex items-center gap-2 border-b border-border px-5 py-4 bg-surface/40">
                <MessageSquare className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium text-text-primary">Agent Workspace</span>
                {hasGeneratedRules && (
                  <span className="ml-auto rounded-full bg-primary/8 px-2.5 py-1 text-[11px] font-medium text-primary">
                    Refining {toDisplayCategory(currentCategory)}
                  </span>
                )}
              </div>
              <ChatInterface
                messages={messages}
                onSendMessage={handleChatSend}
                placeholder={
                  hasGeneratedRules
                    ? `Ask the agent to adjust the ${currentCategory} rules...`
                    : "Describe the full analysis requirement and expected flow..."
                }
                isTyping={isTyping}
              />
            </div>
            <div className="space-y-4">
              {analysisError && (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 shadow-sm">
                  {analysisError}
                </div>
              )}
              <BusinessRulesViewer />
              {hasGeneratedRules && (
                <div className="rounded-2xl border border-border bg-white shadow-sm p-5">
                  <div className="mb-4">
                    <h3 className="text-base font-semibold text-text-primary">
                      Full Business Rules
                    </h3>
                    <p className="text-sm text-text-secondary">
                      Edit the full rule set here, including category assignment.
                    </p>
                  </div>
                  <BusinessRulesTable
                    rules={rules}
                    onRulesChange={handleAllRulesChange}
                    additionalInfo={additionalInfo}
                    onAdditionalInfoChange={setAdditionalInfo}
                    onConfirm={() => {}}
                    onContinueChat={() =>
                      addMessage(
                        "bot",
                        "Update any rule here directly, or ask the agent to revise the full business rule set."
                      )
                    }
                    showCategoryColumn={true}
                    showAdditionalInfo={false}
                    showActions={false}
                  />
                </div>
              )}
            </div>
          </section>

          {hasGeneratedRules ? (
            <>
              <section className="rounded-2xl border border-border bg-white shadow-sm p-5">
                <div className="flex items-center justify-between gap-4 mb-4">
                  <div>
                    <h3 className="text-base font-semibold text-text-primary">
                      Current Analysis Bucket: {toDisplayCategory(currentCategory)}
                    </h3>
                    <p className="text-sm text-text-secondary">
                      This editor is scoped to the active stage only, so the layout stays focused.
                    </p>
                  </div>
                </div>

                <BusinessRulesTable
                  rules={currentStepRules}
                  onRulesChange={mergeCurrentStepRules}
                  additionalInfo={additionalInfo}
                  onAdditionalInfoChange={setAdditionalInfo}
                  onConfirm={() => setShowConfirmModal(true)}
                  onContinueChat={() =>
                    addMessage(
                      "bot",
                      `Tell me what to change in the **${currentCategory}** business rules and I will update that bucket.`
                    )
                  }
                  showCategoryColumn={false}
                />
              </section>

              {(visibleResultCategories.length > 0 || currentResult) && (
                <section className="rounded-2xl border border-border bg-white shadow-sm p-5">
                  <div className="mb-4">
                    <h3 className="text-base font-semibold text-text-primary">
                      Analysis Output History
                    </h3>
                    <p className="text-sm text-text-secondary">
                      Completed stages stay visible here. Scroll to review prior outputs while working on the current step.
                    </p>
                  </div>

                  <div className="max-h-[1400px] space-y-5 overflow-y-auto pr-2">
                    {visibleResultCategories.map((category) => {
                      const storedResult = stepResults.find(
                        (entry) =>
                          normalizeCategory(entry.category) === normalizeCategory(category)
                      )?.result;
                      const isRunning = runningStep === category;
                      const isCompleted = completedSteps.includes(category);
                      const isActiveStage = normalizeCategory(currentCategory) === normalizeCategory(category);
                      const canApproveCurrentStage =
                        isActiveStage && !!currentAIResult && !isCompleted && !isRunning;

                      return (
                        <div
                          key={category}
                          className="rounded-2xl border border-border bg-surface/10 p-4"
                        >
                          <div className="mb-4 flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <h4 className="text-sm font-semibold text-text-primary">
                                {toDisplayCategory(category)}
                              </h4>
                              <p className="mt-1 text-xs text-text-secondary">
                                {isRunning
                                  ? "Analysis is running for this stage."
                                  : isCompleted
                                  ? "Stage approved."
                                  : isActiveStage
                                  ? "Awaiting review for the current stage."
                                  : "Generated output from a previous stage."}
                              </p>
                            </div>
                            <span
                              className={`inline-flex w-fit rounded-full px-3 py-1 text-[11px] font-medium ${
                                isRunning
                                  ? "bg-primary/10 text-primary"
                                  : isCompleted
                                  ? "bg-success/10 text-success"
                                  : "bg-amber-100 text-amber-700"
                              }`}
                            >
                              {isRunning ? "Running" : isCompleted ? "Completed" : "Ready"}
                            </span>
                          </div>

                          {isRunning ? (
                            <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-5 text-sm text-text-secondary">
                              <Loader2 className="h-4 w-4 text-primary animate-spin" />
                              Running backend analysis for {toDisplayCategory(category)}...
                            </div>
                          ) : storedResult ? (
                            <div className="space-y-5">
                              <AIResultsDashboard
                                result={storedResult}
                                analysisName={`${analysisName} - ${toDisplayCategory(category)}`}
                                pythonApiBase={PYTHON_API_BASE}
                              />

                              {canApproveCurrentStage && (
                                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
                                  <p className="text-sm font-medium text-text-primary">
                                    Does this result match the requirement?
                                  </p>
                                  <p className="mt-1 text-xs text-text-secondary">
                                    Approve to move to the next analysis bucket, or go back and revise the current stage rules.
                                  </p>
                                  <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                                    <button
                                      onClick={handleApproveAndContinue}
                                      className="rounded-xl bg-success px-5 py-3 text-sm font-semibold text-white hover:bg-success-light transition-colors"
                                    >
                                      Confirm and Continue
                                    </button>
                                    <button
                                      onClick={handleReviseCurrentStage}
                                      className="rounded-xl border border-border bg-white px-5 py-3 text-sm font-semibold text-primary hover:bg-surface transition-colors"
                                    >
                                      Go Back and Change Rules
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}

                    {currentResult && (
                      <div className="space-y-5 rounded-2xl border border-border bg-surface/10 p-4">
                        <div>
                          <h3 className="text-base font-semibold text-text-primary">
                            {currentResult.title}
                          </h3>
                          <p className="mt-2 text-sm leading-6 text-text-secondary">
                            {currentResult.summary}
                          </p>
                        </div>

                        <div className="grid gap-3 md:grid-cols-3">
                          {currentResult.highlights.map((item) => (
                            <div
                              key={item}
                              className="rounded-2xl border border-border bg-white p-4 text-sm leading-6 text-text-primary"
                            >
                              {item}
                            </div>
                          ))}
                        </div>

                        <div className="overflow-x-auto rounded-2xl border border-border bg-white">
                          <table className="w-full text-sm">
                            <thead className="bg-surface/50">
                              <tr>
                                {currentResult.columns.map((column) => (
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
                              {currentResult.rows.map((row, rowIndex) => (
                                <tr
                                  key={`${row.join("-")}-${rowIndex}`}
                                  className={rowIndex % 2 === 0 ? "bg-white" : "bg-surface/20"}
                                >
                                  {row.map((cell, cellIndex) => (
                                    <td key={`${cell}-${cellIndex}`} className="px-4 py-3 text-text-primary">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          ) : (
            <section className="rounded-2xl border border-dashed border-border bg-white/70 p-10 text-center">
              <h2 className="text-base font-semibold text-text-primary">
                Waiting for AI Rule Generation
              </h2>
              <p className="text-sm text-text-secondary mt-2 max-w-2xl mx-auto">
                Submit the complete analysis request in the agent panel. The AI will generate
                segregated business rules, starting with cohort rules and then the downstream
                analysis categories inferred from the request.
              </p>
            </section>
          )}
        </main>
      </div>

      <ConfirmationModal
        isOpen={showConfirmModal}
        rules={rules}
        additionalInfo={additionalInfo}
        analysisName={analysisName}
        datasetName={datasetName}
        selectedCategory={currentCategory}
        onConfirm={handleRunAnalysis}
        onGoBack={() => setShowConfirmModal(false)}
      />
    </div>
  );
}
