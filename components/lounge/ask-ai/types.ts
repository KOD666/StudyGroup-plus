export type { AskAiCitation } from "@/lib/rag/ask-ai-context";
import type { AskAiCitation } from "@/lib/rag/ask-ai-context";

export interface AiChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  citations?: AskAiCitation[];
}
