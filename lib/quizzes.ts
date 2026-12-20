export const MAX_QUESTIONS_PER_SET = 200;
export const MAX_PROMPT_LENGTH = 1000;
export const MAX_OPTION_LENGTH = 300;
export const MAX_EXPLANATION_LENGTH = 1000;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;

export interface RawQuestionInput {
  prompt: string;
  options: string[];
  correctOption: number;
  explanation?: string | null;
}

export interface QuestionValidationError {
  row?: number;
  field?: string;
  message: string;
}

export function validateQuestion(
  q: RawQuestionInput,
  index?: number
): QuestionValidationError | null {
  const rowNum = index !== undefined ? index + 1 : undefined;

  if (!q.prompt || typeof q.prompt !== "string" || !q.prompt.trim()) {
    return {
      row: rowNum,
      field: "prompt",
      message: `Question prompt is required and cannot be empty.`,
    };
  }

  if (q.prompt.length > MAX_PROMPT_LENGTH) {
    return {
      row: rowNum,
      field: "prompt",
      message: `Prompt exceeds maximum length of ${MAX_PROMPT_LENGTH} characters.`,
    };
  }

  if (!Array.isArray(q.options) || q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS) {
    return {
      row: rowNum,
      field: "options",
      message: `Question must have between ${MIN_OPTIONS} and ${MAX_OPTIONS} options.`,
    };
  }

  for (let i = 0; i < q.options.length; i++) {
    const opt = q.options[i];
    if (typeof opt !== "string" || !opt.trim()) {
      return {
        row: rowNum,
        field: `options[${i}]`,
        message: `Option ${i + 1} cannot be empty.`,
      };
    }
    if (opt.length > MAX_OPTION_LENGTH) {
      return {
        row: rowNum,
        field: `options[${i}]`,
        message: `Option ${i + 1} exceeds maximum length of ${MAX_OPTION_LENGTH} characters.`,
      };
    }
  }

  if (
    typeof q.correctOption !== "number" ||
    q.correctOption < 0 ||
    q.correctOption >= q.options.length ||
    !Number.isInteger(q.correctOption)
  ) {
    return {
      row: rowNum,
      field: "correctOption",
      message: `Correct option must be an integer index between 0 and ${q.options.length - 1}.`,
    };
  }

  if (q.explanation && q.explanation.length > MAX_EXPLANATION_LENGTH) {
    return {
      row: rowNum,
      field: "explanation",
      message: `Explanation exceeds maximum length of ${MAX_EXPLANATION_LENGTH} characters.`,
    };
  }

  return null;
}

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  values.push(current.trim());
  return values;
}

export function parseCsvQuestions(content: string): {
  questions: RawQuestionInput[];
  errors: QuestionValidationError[];
} {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return {
      questions: [],
      errors: [{ message: "CSV file must contain a header row and at least one data row" }],
    };
  }

  const header = parseCsvLine(lines[0] ?? "").map((h) => h.toLowerCase());
  const promptIdx = header.indexOf("prompt");
  const correctIdx =
    header.indexOf("correctanswer") !== -1
      ? header.indexOf("correctanswer")
      : header.indexOf("correct_option");
  const explanationIdx = header.indexOf("explanation");

  if (promptIdx === -1 || correctIdx === -1) {
    return {
      questions: [],
      errors: [
        {
          message:
            "CSV header must contain 'prompt' and 'correctAnswer' (or 'correct_option')",
        },
      ],
    };
  }

  const optionIndices: number[] = [];
  header.forEach((col, idx) => {
    if (
      col.startsWith("option") &&
      idx !== correctIdx &&
      idx !== promptIdx &&
      idx !== explanationIdx
    ) {
      optionIndices.push(idx);
    }
  });

  if (optionIndices.length < 2) {
    return {
      questions: [],
      errors: [{ message: "CSV header must contain at least 2 option columns (e.g. optionA, optionB)" }],
    };
  }

  const questions: RawQuestionInput[] = [];
  const errors: QuestionValidationError[] = [];

  for (let rowIdx = 1; rowIdx < lines.length; rowIdx++) {
    const cols = parseCsvLine(lines[rowIdx] ?? "");
    const prompt = cols[promptIdx] || "";
    const rawCorrect = (cols[correctIdx] || "").trim().toUpperCase();
    const explanation = explanationIdx !== -1 ? cols[explanationIdx] || "" : "";

    const options: string[] = [];
    for (const optIdx of optionIndices) {
      const val = cols[optIdx];
      if (val !== undefined && val.trim()) {
        options.push(val.trim());
      }
    }

    let correctOption = -1;
    if (/^[A-F]$/.test(rawCorrect)) {
      correctOption = rawCorrect.charCodeAt(0) - 65;
    } else if (/^\d+$/.test(rawCorrect)) {
      const num = parseInt(rawCorrect, 10);
      correctOption = num >= 1 && num <= options.length ? num - 1 : num;
    }

    const questionInput: RawQuestionInput = {
      prompt,
      options,
      correctOption,
      explanation: explanation || null,
    };

    const err = validateQuestion(questionInput, rowIdx);
    if (err) errors.push(err);
    else questions.push(questionInput);
  }

  return { questions, errors };
}
