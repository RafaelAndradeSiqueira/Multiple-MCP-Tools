import { HumanMessage } from '@langchain/core/messages';
import { buildGraph } from './graph/factory.ts';

import Fastify from 'fastify';

export const createServer = async () => {
  const graph = await buildGraph();
  const app = Fastify({ logger: true });

  app.post(
    '/chat',
    {
      schema: {
        body: {
          type: 'object',
          required: ['question'],
          properties: {
            question: { type: 'string', minLength: 10 },
          },
        },
      },
    },
    async function (request, reply) {
      try {
        const { question } = request.body as {
          question: string;
        };

        const response = await graph.invoke({
          messages: [new HumanMessage(question)],
        });

        if (response.error) {
          request.log.error({ error: response.error }, 'Graph finished with error');
        }

        return reply.send(
          response.answer ?? response.messages.at(-1)?.text ?? 'No response generated.',
        );
      } catch (error) {
        request.log.error(error, 'Error processing request');
        return reply.status(500).send({
          error: 'An error occurred while processing your request.',
        });
      }
    },
  );

  return app;
};
