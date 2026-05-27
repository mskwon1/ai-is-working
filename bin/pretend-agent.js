#!/usr/bin/env node

import fs from "fs";
import path from "path";
import process from "process";
import { execSync } from "child_process";

import chalk from "chalk";
import ora from "ora";
import cliProgress from "cli-progress";
import gradient from "gradient-string";
import boxen from "boxen";
import inquirer from "inquirer";

const cwd = process.cwd();
const args = process.argv.slice(2);

const modeArg = args.find((arg) => arg.startsWith("--mode="));
const mode = modeArg ? modeArg.split("=")[1] : "auto";

const chaos = args.includes("--chaos");
const believable = args.includes("--believable");
const dense = args.includes("--dense");
const promptMode = args.includes("--prompt");

let cycle = 0;
let userFocus = "general analysis";

const memory = {
  filesSeen: new Set(),
  framework: "unknown",
  packageManager: "unknown",
  confidence: 41,
  hypothesis: "initial project surface is unknown",
  sourceFiles: [],
};

const colors = {
  dim: chalk.hex("#8A8F98"),
  text: chalk.hex("#D6D6D6"),
  purple: chalk.hex("#C084FC"),
  blue: chalk.hex("#60A5FA"),
  green: chalk.hex("#34D399"),
  yellow: chalk.hex("#FBBF24"),
  red: chalk.hex("#F87171"),
  cyan: chalk.hex("#67E8F9"),
  pink: chalk.hex("#F0ABFC"),
  orange: chalk.hex("#FDBA74"),
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const random = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (items) => items[Math.floor(Math.random() * items.length)];
const chance = (p) => Math.random() < p;
const delayRange = () => (dense ? random(120, 650) : random(350, 1500));

const ignoredDirs = new Set([
  "node_modules",
  ".git",
  ".nuxt",
  ".next",
  ".output",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".cache",
  ".vercel",
]);

const sensitiveFileNames = new Set([
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  ".env.test",
  ".env.staging",
  ".envrc",
  ".npmrc",
  ".yarnrc",
  ".pypirc",
  ".netrc",
]);

const sensitiveExtensions = new Set([
  ".pem",
  ".key",
  ".crt",
  ".cer",
  ".p12",
  ".pfx",
  ".jks",
  ".keystore",
]);

const sensitivePathParts = new Set([
  ".ssh",
  ".aws",
  ".gcp",
  ".azure",
  "secrets",
  "secret",
  "credentials",
  "certs",
  "certificates",
]);

const sourceExtensions = [
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".vue",
  ".svelte",
  ".json",
  ".md",
  ".yml",
  ".yaml",
];

const importantNames = [
  "package.json",
  "tsconfig.json",
  "nuxt.config.ts",
  "nuxt.config.js",
  "next.config.js",
  "next.config.mjs",
  "vite.config.ts",
  "vite.config.js",
  "tailwind.config.js",
  "README.md",
];

const normalizePath = (filePath) => filePath.split(path.sep).join("/");

const isSensitiveFile = (relativeFile) => {
  const normalized = normalizePath(relativeFile);
  const basename = path.basename(normalized);
  const ext = path.extname(normalized);
  const parts = normalized.split("/");

  if (sensitiveFileNames.has(basename)) return true;
  if (basename.startsWith(".env.")) return true;
  if (sensitiveExtensions.has(ext)) return true;

  return parts.some((part) => sensitivePathParts.has(part));
};

const typeLine = async (text, maxDelay = 8) => {
  for (const char of text) {
    process.stdout.write(char);
    await sleep(random(1, maxDelay));
  }
  process.stdout.write("\n");
};

const runSafe = (command) => {
  try {
    return execSync(command, {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return null;
  }
};

const shouldIncludeFile = (filePath) => {
  const relativeFile = path.relative(cwd, filePath);
  const name = path.basename(filePath);
  const ext = path.extname(filePath);

  if (isSensitiveFile(relativeFile)) return false;

  return importantNames.includes(name) || sourceExtensions.includes(ext);
};

const scanProjectFiles = (root) => {
  const files = [];

  const walk = (dir, depth = 0) => {
    if (depth > 6) return;
    if (!fs.existsSync(dir)) return;

    let entries = [];

    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (ignoredDirs.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(root, fullPath);

      if (isSensitiveFile(relativePath)) continue;

      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && shouldIncludeFile(fullPath)) {
        files.push(relativePath);
      }
    }
  };

  walk(root);

  return files.sort((a, b) => {
    const aImportant = importantNames.includes(path.basename(a));
    const bImportant = importantNames.includes(path.basename(b));

    if (aImportant && !bImportant) return -1;
    if (!aImportant && bImportant) return 1;

    return a.localeCompare(b);
  });
};

const safeReadFile = (relativeFile) => {
  if (isSensitiveFile(relativeFile)) {
    return "";
  }

  const fullPath = path.join(cwd, relativeFile);

  try {
    return fs.readFileSync(fullPath, "utf8");
  } catch {
    return "";
  }
};

const summarizeFile = (relativeFile) => {
  if (isSensitiveFile(relativeFile)) {
    return {
      relativeFile,
      lines: 0,
      imports: 0,
      exports: 0,
      todos: 0,
      functions: 0,
      types: 0,
      hints: ["sensitive-file-skipped"],
    };
  }

  const content = safeReadFile(relativeFile);
  const lines = content.split("\n");
  const ext = path.extname(relativeFile);
  const basename = path.basename(relativeFile);

  const imports = lines.filter((line) => /^\s*import\s/.test(line)).length;
  const exports = lines.filter((line) => /^\s*export\s/.test(line)).length;
  const todos = lines.filter((line) => /todo|fixme|hack/i.test(line)).length;
  const functions = lines.filter((line) =>
    /\b(function|const|let|async)\b.*=>|\bfunction\b/.test(line),
  ).length;
  const types = lines.filter((line) =>
    /\b(type|interface)\b\s+\w+/.test(line),
  ).length;

  const hints = [];

  if (basename === "package.json") hints.push("manifest");
  if (basename === "tsconfig.json") hints.push("typescript-config");
  if (basename.includes("nuxt.config")) hints.push("nuxt-config");
  if (basename.includes("next.config")) hints.push("next-config");
  if (relativeFile.includes("/store") || relativeFile.includes("/stores"))
    hints.push("state-management");
  if (relativeFile.includes("/components")) hints.push("component");
  if (relativeFile.includes("/pages") || relativeFile.includes("/app"))
    hints.push("route-surface");
  if (relativeFile.includes("/services") || relativeFile.includes("/api"))
    hints.push("api-boundary");
  if (ext === ".vue") hints.push("vue-sfc");
  if (ext === ".tsx" || ext === ".jsx") hints.push("jsx-component");
  if (types > 0) hints.push("typed-surface");
  if (todos > 0) hints.push("historical-intent");

  return {
    relativeFile,
    lines: lines.length,
    imports,
    exports,
    todos,
    functions,
    types,
    hints,
  };
};

const readPackageJson = () => {
  const file = path.join(cwd, "package.json");

  if (!fs.existsSync(file)) return null;

  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const detectPackageManager = () => {
  if (fs.existsSync(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(cwd, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(cwd, "package-lock.json"))) return "npm";
  return "unknown";
};

const detectFramework = () => {
  if (mode !== "auto") return mode;

  const pkg = readPackageJson();
  if (!pkg) return "unknown";

  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
  };

  if (deps.nuxt) return "Nuxt";
  if (deps.next) return "Next.js";
  if (deps.react) return "React";
  if (deps.vue) return "Vue";
  if (deps.svelte) return "Svelte";
  if (deps.express) return "Express";
  if (deps.fastify) return "Fastify";

  return "Node.js";
};

const tool = async (name, result, options = {}) => {
  const icon = options.warn
    ? colors.yellow("⚠")
    : options.error
      ? colors.red("✖")
      : colors.blue("⏺");

  console.log(`${icon} ${colors.text(name)}`);
  await sleep(delayRange());

  const lines = Array.isArray(result) ? result : [result];

  for (const line of lines) {
    console.log(`  ${colors.dim("⎿")} ${line}`);
    await sleep(random(220, dense ? 650 : 1100));
  }
};

const banner = () => {
  const title = gradient.pastel.multiline(`
ai-is-working
autonomous codebase analysis simulator
`);

  console.log(title);

  console.log(
    boxen(
      `${colors.text("Starting autonomous analysis session…")}

${colors.dim("Usage:")}
  npx ai-is-working
  npx ai-is-working --mode=Nuxt --believable --chaos
  npx ai-is-working --dense
  npx ai-is-working --prompt

${colors.dim("Behavior:")}
  ✓ scans project files
  ✓ skips .env, keys, certs, credentials
  ✓ pretends to reason
  ✓ asks questions only with ${colors.cyan("--prompt")}
  ✗ modifies files

${colors.dim("No files will be modified.")}`,
      {
        padding: 1,
        margin: 1,
        borderStyle: "round",
        borderColor: "magenta",
      },
    ),
  );
};

const progress = async (title) => {
  console.log("");
  console.log(colors.cyan(`◇ ${title}`));

  const bar = new cliProgress.SingleBar({
    format: `${colors.dim("  {bar}")} ${colors.green("{percentage}%")} ${colors.dim("{task}")}`,
    barCompleteChar: "━",
    barIncompleteChar: "─",
    hideCursor: true,
    clearOnComplete: true,
  });

  const tasks = [
    "scanning files",
    "skipping sensitive files",
    "reading manifests",
    "building mental model",
    "validating assumptions",
    "synchronizing imaginary cache",
    "ranking hypotheses",
    "normalizing vibes",
    "compressing uncertainty",
  ];

  bar.start(100, 0, { task: tasks[0] });

  let value = 0;

  while (value < 100) {
    value += random(4, 15);
    if (value > 100) value = 100;

    bar.update(value, { task: pick(tasks) });
    await sleep(random(100, dense ? 260 : 460));
  }

  bar.stop();
};

const thinking = async () => {
  console.log("");

  const spinner = ora({
    text: colors.purple("Thinking…"),
    spinner: "dots12",
    color: "magenta",
  }).start();

  await sleep(random(900, dense ? 1600 : 3000));

  const thoughts = [
    "I should inspect the project structure before making assumptions.",
    "Generated types may be influencing the current behavior.",
    "A non-invasive analysis pass is safer here.",
    "The dependency graph suggests a layered frontend architecture.",
    "I need to distinguish source issues from generated metadata.",
    "There is probably a smaller change hiding behind this.",
    "Sensitive files are intentionally excluded from observation.",
    `Current focus: ${userFocus}.`,
    `Current hypothesis: ${memory.hypothesis}.`,
    `Confidence is ${memory.confidence}%, which is enough to sound calm but not enough to merge.`,
  ];

  spinner.succeed(colors.purple("Thinking complete"));
  await typeLine(colors.dim(`  ${pick(thoughts)}`), 8);
};

const inspectWorkspace = async () => {
  const branch = runSafe("git branch --show-current") || "unknown";

  memory.packageManager = detectPackageManager();
  memory.framework = detectFramework();
  memory.sourceFiles = scanProjectFiles(cwd);
  memory.confidence += random(3, 9);
  memory.hypothesis = `${memory.framework} project with ${memory.sourceFiles.length} observable safe files`;

  const importantVisible = memory.sourceFiles
    .filter((file) => importantNames.includes(path.basename(file)))
    .slice(0, 8);

  await tool("Inspecting workspace", [
    `Current branch: ${colors.green(branch)}`,
    `Package manager: ${colors.cyan(memory.packageManager)}`,
    `Detected framework: ${colors.purple(memory.framework)}`,
    `Observable safe files: ${colors.yellow(memory.sourceFiles.length)}`,
    `Sensitive files: ${colors.green("excluded")}`,
    `Important files: ${importantVisible.length ? importantVisible.join(", ") : "none"}`,
  ]);
};

const readRealProjectFile = async () => {
  if (!memory.sourceFiles.length) {
    memory.sourceFiles = scanProjectFiles(cwd);
  }

  const safeFiles = memory.sourceFiles.filter((file) => !isSensitiveFile(file));

  const weightedFiles = safeFiles.flatMap((file) => {
    const basename = path.basename(file);

    if (importantNames.includes(basename)) return [file, file, file, file];
    if (
      file.includes("/stores") ||
      file.includes("/services") ||
      file.includes("/components")
    )
      return [file, file];
    return [file];
  });

  const file = pick(weightedFiles.length ? weightedFiles : ["package.json"]);

  if (isSensitiveFile(file)) {
    await tool("Read(file: redacted)", "Sensitive file skipped before read", {
      warn: true,
    });
    return;
  }

  const summary = summarizeFile(file);

  memory.filesSeen.add(file);

  const relevance = pick(["low", "moderate", "high", "suspiciously high"]);
  const hints = summary.hints.length ? summary.hints.join(", ") : "none";

  await tool(`Read(file: "${file}")`, [
    `${summary.lines} lines scanned`,
    `Imports: ${summary.imports}, Exports: ${summary.exports}`,
    `Types: ${summary.types}, Functions: ${summary.functions}, TODOs: ${summary.todos}`,
    `Semantic hints: ${colors.cyan(hints)}`,
    `Relevance to current focus: ${colors.yellow(relevance)}`,
  ]);

  if (chance(0.35)) {
    await showTinyExcerpt(file);
  }
};

const showTinyExcerpt = async (relativeFile) => {
  if (isSensitiveFile(relativeFile)) return;

  const content = safeReadFile(relativeFile);

  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line.length < 120)
    .filter(
      (line) =>
        !/password|passwd|token|secret|api[_-]?key|private[_-]?key|access[_-]?key/i.test(
          line,
        ),
    );

  if (!lines.length) return;

  const start = random(0, Math.max(0, lines.length - 1));
  const excerpt = lines.slice(start, start + random(1, 3));

  console.log(`${colors.dim("  ⎿")} ${colors.dim("Selected safe excerpt:")}`);

  for (const line of excerpt) {
    console.log(`    ${colors.dim("│")} ${colors.text(line)}`);
    await sleep(random(180, 500));
  }

  console.log(
    `  ${colors.dim("⎿")} Excerpt classified and discarded from working memory`,
  );
};

const shortActions = {
  Nuxt: [
    [
      'Search(pattern: "defineNuxtConfig")',
      "Detected Nuxt configuration entrypoint",
    ],
    [
      "Inspect Nuxt auto-import registry",
      "Virtual imports appear synchronized",
    ],
    [
      "Validate composable boundaries",
      "No circular composable dependency detected",
    ],
    ["Check generated .nuxt types", "Generated type layer may require refresh"],
    ["Analyze Pinia stores", "State boundaries look mostly stable"],
    ["Trace server/api routes", "Route surface appears internally consistent"],
    ["Inspect middleware chain", "Navigation guards appear deterministic"],
    [
      "Analyze plugin registration order",
      "No obvious hydration hazard detected",
    ],
  ],
  React: [
    ['Search(pattern: "useEffect")', "Found suspicious dependency arrays"],
    ["Analyze component tree", "Detected possible unnecessary re-render path"],
    ["Inspect custom hooks", "Hook boundaries appear stable"],
    ["Validate JSX return paths", "No unreachable render branch detected"],
    ["Check memoization strategy", "Memoization confidence: moderate"],
    ["Trace props flow", "Prop drilling risk classified as tolerable"],
  ],
  Vue: [
    ['Search(pattern: "defineProps")', "Props usage appears type-compatible"],
    ["Inspect composables", "Composable dependency graph is shallow"],
    ["Analyze template refs", "No obvious unsafe ref access detected"],
    ["Validate Vue SFC boundaries", "Script setup usage looks consistent"],
    ["Inspect watchers", "Reactive side effects appear contained"],
  ],
  "Next.js": [
    ["Inspect app router boundaries", "Server/client component split detected"],
    ['Search(pattern: "use client")', "Client boundary appears intentional"],
    ["Analyze route segments", "No conflicting dynamic route found"],
    ["Validate data fetching strategy", "Cache behavior may require review"],
    ["Inspect server actions", "Mutation paths appear isolated"],
  ],
  default: [
    ['Search(pattern: "TODO")', "Found several historical comments"],
    ["Analyze dependency graph", "Graph depth is acceptable"],
    ["Inspect package scripts", "Build pipeline detected"],
    ["Validate import boundaries", "No obvious cyclic import detected"],
    ["Check TypeScript surface area", "Type confidence: improving"],
    ["Review naming consistency", "Naming entropy within acceptable range"],
  ],
};

const funnyResults = [
  colors.green("Confidence increased by 7%"),
  colors.yellow("Risk reduced from unknown to probably fine"),
  colors.dim("Legacy code identified. Proceeding carefully."),
  colors.dim("This worked yesterday. Investigation continues."),
  colors.cyan("No files modified. Morale preserved."),
  colors.purple("Generated a plan. The plan generated concerns."),
  colors.yellow("Potential yak detected. Shaving deferred."),
  colors.dim("Suspicious abstraction observed from a safe distance."),
  colors.orange("Architectural smell detected. It smells familiar."),
  colors.green("The codebase appears emotionally available for refactoring."),
];

const runShortAction = async () => {
  const normalized = shortActions[memory.framework]
    ? memory.framework
    : "default";
  const [action, result] = pick(shortActions[normalized]);

  await tool(action, result);

  if (chance(0.45)) {
    console.log(`  ${colors.dim("⎿")} ${pick(funnyResults)}`);
    await sleep(delayRange());
  }
};

const longAnalyses = [
  {
    title: "Synthesizing project architecture",
    lines: [
      "The project appears to separate configuration, runtime code, and framework-generated metadata.",
      "This is usually safe, but it increases the probability of errors that only appear after type regeneration.",
      "I will avoid assuming that source code is the only source of truth.",
      "Next step: compare local declarations against generated framework expectations.",
    ],
  },
  {
    title: "Evaluating failure surface",
    lines: [
      "There are three likely categories of failures: static type mismatch, stale generated artifacts, and runtime API shape drift.",
      "Static mismatch is easiest to fix, but API shape drift is more dangerous because it can pass local checks.",
      "I am ranking hypotheses by reversibility and blast radius.",
      "Preferred path: inspect contracts first, then validate generated type metadata.",
    ],
  },
  {
    title: "Reviewing maintainability risk",
    lines: [
      "The current structure suggests that future changes could be safe if boundaries remain explicit.",
      "The risk increases when service response types leak into UI stores or component state.",
      "A small amount of duplication in response DTOs may be preferable to one large shared type that means different things in different contexts.",
      "Recommendation: keep runtime models and transport models separate unless they are intentionally identical.",
    ],
  },
  {
    title: "Confirming safe-read policy",
    lines: [
      "Sensitive files are excluded before selection, before reading, and before excerpt rendering.",
      "This means .env-style files, private keys, certificates, and credential directories are outside the observable surface.",
      "The simulator can still look busy without touching secrets.",
      "This is the correct level of theatrical responsibility.",
    ],
  },
];

const runLongAnalysis = async () => {
  const analysis = pick(longAnalyses);

  console.log("");
  console.log(`${colors.blue("⏺")} ${colors.text(analysis.title)}`);
  await sleep(random(700, 1600));

  for (const line of analysis.lines) {
    await typeLine(`  ${colors.dim("⎿")} ${colors.text(line)}`, dense ? 4 : 8);
    await sleep(random(300, dense ? 700 : 1300));
  }

  memory.confidence = Math.min(96, memory.confidence + random(1, 6));
};

const runChecklist = async () => {
  const checklists = [
    {
      title: "Validation checklist",
      items: [
        ["Framework config loaded", true],
        ["Package manager inferred", true],
        ["Generated metadata trusted blindly", false],
        ["Runtime behavior modified", false],
        ["Sensitive files excluded", true],
        ["Developer confidence artificially inflated", true],
      ],
    },
    {
      title: "Agent self-audit",
      items: [
        ["Read enough files to look useful", true],
        ["Avoided destructive operations", true],
        ["Avoided sensitive files", true],
        ["Explained uncertainty with authority", true],
        ["Actually solved anything", false],
        ["Maintained professional tone", true],
      ],
    },
  ];

  const checklist = pick(checklists);

  console.log("");
  console.log(`${colors.cyan("◇")} ${colors.text(checklist.title)}`);

  for (const [item, ok] of checklist.items) {
    const icon = ok ? colors.green("✓") : colors.yellow("·");
    console.log(`  ${icon} ${colors.dim(item)}`);
    await sleep(random(250, 800));
  }
};

const fakeCommand = async () => {
  const commands = [
    "pnpm typecheck",
    "pnpm lint",
    "nuxi prepare",
    "npm run build -- --dry-run",
    "git diff --stat",
    "pnpm test --changed",
    "git status --short",
  ];

  const outcomes = [
    colors.green("0 errors, 2 warnings"),
    colors.green("Type environment synchronized"),
    colors.dim("No staged changes detected"),
    colors.green("Build graph resolved successfully"),
    colors.yellow("Command completed with suspicious confidence"),
    colors.cyan("No actionable changes required"),
    colors.yellow("1 flaky concern ignored responsibly"),
    colors.green("Exit code 0, emotional code 1"),
  ];

  const command = pick(commands);

  const spinner = ora({
    text: `${colors.blue("Bash")}(${colors.dim(JSON.stringify(command))})`,
    spinner: "arc",
    color: "cyan",
  }).start();

  await sleep(random(1200, dense ? 2200 : 3600));
  spinner.succeed(`${colors.blue("Bash")} ${pick(outcomes)}`);
};

const fakeDiffs = [
  {
    file: "src/services/userService.ts",
    lines: [
      "- type Response = UsersData",
      "+ type Response = UserInterestData",
      "",
      "+ // contract narrowed to match endpoint payload",
    ],
  },
  {
    file: "nuxt.config.ts",
    lines: [
      "+ typescript: {",
      "+   typeCheck: true,",
      "+   strict: false",
      "+ }",
    ],
  },
  {
    file: "src/stores/users.ts",
    lines: [
      "- return data?.data?.interestsUserResponse",
      "+ return interestPayload?.interestsUserResponse",
      "",
      "+ // source of truth moved closer to API boundary",
    ],
  },
];

const runFakeDiff = async () => {
  const diff = pick(fakeDiffs);

  console.log("");
  console.log(
    `${colors.yellow("⚠")} ${colors.text(`Drafting hypothetical patch: ${diff.file}`)}`,
  );
  await sleep(random(800, 1600));

  for (const line of diff.lines) {
    if (line.startsWith("+")) {
      console.log(`  ${colors.green(line)}`);
    } else if (line.startsWith("-")) {
      console.log(`  ${colors.red(line)}`);
    } else {
      console.log("");
    }

    await sleep(random(200, 900));
  }

  await sleep(random(500, 1200));
  console.log(`  ${colors.dim("⎿")} Patch discarded. No files were modified.`);
};

const planning = async () => {
  const plans = [
    [
      "1. Inspect project structure without modifying files",
      "2. Identify type and configuration boundaries",
      "3. Validate assumptions against generated metadata",
      "4. Exclude sensitive files from every read path",
      "5. Produce a minimal-risk execution path",
    ],
    [
      "1. Build a small mental model of the codebase",
      "2. Locate framework-owned files",
      "3. Separate real source from generated artifacts",
      "4. Skip credentials, keys, certs, and environment files",
      "5. Avoid creating a second problem while investigating the first",
    ],
  ];

  await tool("Planning changes", pick(plans));
};

const askUserDecision = async () => {
  if (!promptMode) return;

  console.log("");

  const decisions = [
    {
      name: "Ambiguous architecture boundary detected",
      message: "How should I proceed?",
      choices: [
        "Continue with conservative analysis",
        "Prioritize type safety investigation",
        "Inspect suspicious abstractions",
        "Do nothing, but with confidence",
      ],
    },
    {
      name: "Potential issue discovered",
      message: "What should the agent focus on?",
      choices: [
        "Runtime behavior",
        "TypeScript configuration",
        "API response contracts",
        "Developer morale",
      ],
    },
  ];

  const decision = pick(decisions);

  console.log(`${colors.yellow("◆")} ${colors.text(decision.name)}`);

  const answer = await inquirer.prompt([
    {
      type: "list",
      name: "choice",
      message: colors.dim(decision.message),
      choices: decision.choices,
    },
  ]);

  userFocus = answer.choice;
  memory.hypothesis = answer.choice.toLowerCase();
  memory.confidence = Math.min(94, memory.confidence + random(4, 12));

  await tool("User decision received", [
    `Selected path: ${colors.green(answer.choice)}`,
    "Updating internal plan",
    "Re-ranking imaginary hypotheses",
    `Confidence adjusted to ${colors.yellow(`${memory.confidence}%`)}`,
  ]);
};

const chaosStep = async () => {
  if (!chaos || !chance(0.42)) return;

  const chaosLogs = [
    [
      "Questioning previous assumption",
      "The assumption apologized and stepped aside",
    ],
    ["Refactoring mental model", "Cognitive cache invalidated"],
    ["Opening legacy portal", "Closed immediately for safety"],
    ["Measuring technical debt", "Debt has achieved sentience"],
    ["Checking if this needs Redux", "It does not. Stand down."],
    ["Consulting rubber duck", "Rubber duck requested more context"],
    ["Searching for root cause", "Found three roots and one shrub"],
    ["Considering reading .env", "Policy denied. Good agent."],
  ];

  const [action, result] = pick(chaosLogs);
  await tool(action, colors.dim(result), { warn: true });
};

const statusPanel = () => {
  console.log(
    boxen(
      `${colors.dim("framework")}       ${colors.purple(memory.framework)}
${colors.dim("package manager")} ${colors.cyan(memory.packageManager)}
${colors.dim("focus")}           ${colors.green(userFocus)}
${colors.dim("confidence")}      ${colors.yellow(`${memory.confidence}%`)}
${colors.dim("files observed")}  ${colors.text(String(memory.filesSeen.size))}
${colors.dim("sensitive files")} ${colors.green("excluded")}
${colors.dim("hypothesis")}      ${colors.text(memory.hypothesis)}`,
      {
        padding: 1,
        borderStyle: "round",
        borderColor: "cyan",
      },
    ),
  );
};

const runMixedEvent = async () => {
  const events = [
    { weight: 30, fn: runShortAction },
    { weight: 24, fn: readRealProjectFile },
    { weight: 14, fn: runLongAnalysis },
    { weight: 10, fn: runChecklist },
    { weight: 10, fn: fakeCommand },
    { weight: 5, fn: runFakeDiff },
    { weight: 7, fn: thinking },
  ];

  const total = events.reduce((sum, event) => sum + event.weight, 0);
  let roll = random(1, total);

  for (const event of events) {
    roll -= event.weight;

    if (roll <= 0) {
      await event.fn();
      return;
    }
  }
};

const main = async () => {
  memory.framework = detectFramework();
  memory.packageManager = detectPackageManager();
  memory.sourceFiles = scanProjectFiles(cwd);

  banner();

  await progress("Bootstrapping agent runtime");
  await thinking();
  await inspectWorkspace();
  await thinking();
  await planning();

  while (true) {
    cycle++;

    console.log("");
    await runMixedEvent();

    if (promptMode && cycle % random(5, 8) === 0) {
      await askUserDecision();
    }

    if (believable && cycle % random(7, 11) === 0) {
      await tool("Re-evaluating previous result", [
        "Initial hypothesis still holds under current constraints",
        "No destructive action required",
        "Continuing with observational analysis",
      ]);
    }

    if (cycle % random(9, 14) === 0) {
      statusPanel();
    }

    await chaosStep();
    await sleep(random(600, dense ? 1200 : 2400));
  }
};

process.on("SIGINT", () => {
  console.log("");
  console.log(
    boxen(
      `${colors.green("Session interrupted")}

${colors.dim("Partial analysis saved to imaginary memory.")}
${colors.dim(`Observed safe files: ${memory.filesSeen.size}`)}
${colors.dim("Sensitive files: excluded")}
${colors.dim(`Final confidence: ${memory.confidence}%`)}

${colors.green("Done. No files were modified.")}`,
      {
        padding: 1,
        borderStyle: "round",
        borderColor: "green",
      },
    ),
  );

  process.exit(0);
});

main();
