import { readFileSync } from 'fs';
import { createServer } from './server.ts';

const app = await createServer();

await app.listen({ port: 3000, host: '0.0.0.0' });

const salesData = readFileSync('./data/sales-complete.csv', 'utf-8');

const question = `
Rank the top 5 most sold products:

${salesData}
`;

app
  .inject({
    method: 'POST',
    url: '/chat',
    payload: {
      question,
    },
  })
  .then((response) => {
    app.log.info({ statusCode: response.statusCode, answer: response.body }, '/chat finished');
    process.exit(0);
  })
  .catch((error) => {
    app.log.error(error, 'Error testing /chat endpoint');
    process.exit(1);
  });
