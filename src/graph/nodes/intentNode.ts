import { AIMessage } from 'langchain';
import { OpenRouterService } from '../../services/openRouterService.ts';
import type { GraphState } from '../state.ts';
import { getSystemPrompt, type IntentData, IntentSchema } from '../../prompts/v1/identifyIntent.ts';

export function intentNode(openRouterService: OpenRouterService) {
  return async (state: GraphState): Promise<Partial<GraphState>> => {
    try {
      const rawQuestion = state.messages.at(-1)!.text as string;
      const result = await openRouterService.generateStructured(
        getSystemPrompt(),
        rawQuestion,
        IntentSchema,
      );

      const parsed = result.data as IntentData;
      if (!parsed.intent || !parsed.fileType) {
        throw new Error('Intent or fileType is missing in the parsed result');
      }

      parsed.fileName ??= `data.${parsed.fileType}`;

      return {
        intent: parsed.intent,
        fileContent: parsed.fileContent ?? '',
        fileName: parsed.fileName,
      };
    } catch (error) {
      return {
        messages: [
          new AIMessage(
            'Sorry, I had trouble understanding the intent. Please rephrase your question or provide more details.',
          ),
        ],
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  };
}
