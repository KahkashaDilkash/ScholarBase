import type { ExtractionColumnInput, SynthFramework } from "./types";

export const MAX_SYNTH_PROJECT_TITLE = 120;
export const MAX_SYNTH_RESEARCH_QUESTION = 500;
export const MAX_SYNTH_CRITERION = 200;
export const MAX_SYNTH_EXCLUSION_REASON = 120;
export const MAX_SYNTH_COLUMN_LABEL = 48;
export const MAX_SYNTH_COLUMN_PROMPT = 240;
export const MAX_SYNTH_NOTE = 1000;
export const MAX_SYNTH_GEMINI_KEY = 256;
export const MAX_SYNTH_SEARCH_QUERY = 400;
export const MAX_SYNTH_PAPER_TEXT = 65_000;
/** Groq's context is smaller, so a long paper is truncated before extraction. */
export const MAX_GROQ_PAPER_TEXT = 24_000;
export const MAX_SHARED_SYNTH_EXTRACTIONS_PER_DAY = 15;

export const FRAMEWORK_ROLES: Record<SynthFramework, string[]> = {
  PICO: ["Population / Context", "Intervention / Exposure", "Comparator", "Outcome"],
  SPIDER: ["Sample", "Phenomenon of Interest", "Design", "Evaluation", "Research Type"],
  PCC: ["Population", "Concept", "Context"],
  CUSTOM: ["Concept Block 1", "Concept Block 2", "Concept Block 3"],
};

export const STANDARD_EXCLUSION_REASONS = [
  "Wrong population or domain",
  "No empirical data / conceptual only",
  "Wrong methodology or study design",
  "Not in target journal quality tier",
  "Duplicate record",
  "Full text unavailable",
  "Non-English full text",
  "Out of publication date window",
] as const;

export const EXTRACTION_PRESETS: Record<
  string,
  { label: string; description: string; columns: ExtractionColumnInput[] }
> = {
  empirical_quant: {
    label: "Empirical Quantitative",
    description: "Ideal for Finance, Management, Economics & Social Sciences",
    columns: [
      {
        key: "methodology",
        label: "Methodology & Model",
        promptInstruction: "Research design, econometric/statistical model, and estimation strategy.",
        dataType: "TEXT",
      },
      {
        key: "tools_software",
        label: "Tools / Software",
        promptInstruction: "Statistical software, libraries, or analytical tools used (e.g., SmartPLS, Stata, Python, R).",
        dataType: "LIST",
      },
      {
        key: "dataset_sample",
        label: "Dataset & Sample Size",
        promptInstruction: "Data source, geography, time period, and exact sample size N.",
        dataType: "TEXT",
      },
      {
        key: "key_findings",
        label: "Key Findings",
        promptInstruction: "Primary empirical results, direction of effects, and statistical significance.",
        dataType: "TEXT",
      },
      {
        key: "research_gap",
        label: "Limitations & Gap",
        promptInstruction: "Author-acknowledged limitations or future research directions.",
        dataType: "TEXT",
      },
    ],
  },
  slr_meta: {
    label: "Systematic Review / Meta-Analysis",
    description: "Synthesizing prior reviews, frameworks, and moderators",
    columns: [
      {
        key: "theory_framework",
        label: "Theoretical Lens",
        promptInstruction: "Core theory or conceptual framework applied.",
        dataType: "TEXT",
      },
      {
        key: "constructs",
        label: "Key Variables / Constructs",
        promptInstruction: "Independent, dependent, mediating, and moderating variables.",
        dataType: "LIST",
      },
      {
        key: "sample_context",
        label: "Sample & Context",
        promptInstruction: "Industry, country, sample size, and study period.",
        dataType: "TEXT",
      },
      {
        key: "key_findings",
        label: "Core Findings",
        promptInstruction: "Main conclusions and hypothesis support status.",
        dataType: "TEXT",
      },
      {
        key: "future_agenda",
        label: "Future Research Gap",
        promptInstruction: "Unanswered questions or contradictions noted by authors.",
        dataType: "TEXT",
      },
    ],
  },
  cs_ml: {
    label: "Computer Science / ML Benchmark",
    description: "Architectures, benchmarks, metrics, and baselines",
    columns: [
      {
        key: "architecture",
        label: "Model / Method",
        promptInstruction: "Proposed architecture, algorithm, or system design.",
        dataType: "TEXT",
      },
      {
        key: "datasets",
        label: "Datasets & Benchmarks",
        promptInstruction: "Datasets, corpora, or environments evaluated.",
        dataType: "LIST",
      },
      {
        key: "metrics",
        label: "Metrics & Results",
        promptInstruction: "Reported evaluation metrics and gains over baselines.",
        dataType: "TEXT",
      },
      {
        key: "compute_tools",
        label: "Frameworks / Hardware",
        promptInstruction: "Frameworks (PyTorch, JAX, etc.), hardware, or code availability.",
        dataType: "TEXT",
      },
      {
        key: "limitations",
        label: "Limitations",
        promptInstruction: "Failure modes, compute bottlenecks, or dataset constraints.",
        dataType: "TEXT",
      },
    ],
  },
  qualitative: {
    label: "Qualitative / Case Study",
    description: "Interviews, ethnography, thematic & grounded theory",
    columns: [
      {
        key: "design",
        label: "Qualitative Design",
        promptInstruction: "Case study, grounded theory, phenomenology, or thematic analysis.",
        dataType: "TEXT",
      },
      {
        key: "participants",
        label: "Participants & Setting",
        promptInstruction: "Number of interviewees/cases, roles, and organizational context.",
        dataType: "TEXT",
      },
      {
        key: "themes",
        label: "Emerging Themes",
        promptInstruction: "Primary themes, categories, or propositions developed.",
        dataType: "LIST",
      },
      {
        key: "trustworthiness",
        label: "Rigor & Coding Tool",
        promptInstruction: "Triangulation, member checking, or qualitative coding software (NVivo, Atlas.ti).",
        dataType: "TEXT",
      },
      {
        key: "research_gap",
        label: "Transferability & Gap",
        promptInstruction: "Boundary conditions and future qualitative directions.",
        dataType: "TEXT",
      },
    ],
  },
};
