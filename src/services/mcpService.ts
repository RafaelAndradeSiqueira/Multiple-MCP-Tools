import { MultiServerMCPClient } from '@langchain/mcp-adapters';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { getMongoDBTool } from '../tools/mongodbTool.ts';
import { getFSTool } from '../tools/fsTool.ts';
import { getCSVTOJSONTool } from '../tools/csvToJSONTool.ts';

const fixMongoAggregateSchema = (tools: StructuredToolInterface[]) => {
  for (const tool of tools) {
    if (tool.name !== 'aggregate') continue;

    const pipeline = (tool.schema as any)?.properties?.pipeline;
    if (!pipeline?.items) continue;

    pipeline.items = {
      type: 'object',
      additionalProperties: true,
      description:
        'A MongoDB aggregation stage, e.g. { "$match": {...} }, { "$group": {...} }, { "$sort": {...} }',
    };
  }
  return tools;
};

export const getMCPTools = async () => {
  const client = new MultiServerMCPClient({
    mcpServers: {
      ...getMongoDBTool(),
      ...getFSTool(),
    },
  });

  const mcpTools = fixMongoAggregateSchema(await client.getTools());

  return [...mcpTools, getCSVTOJSONTool()];
};
